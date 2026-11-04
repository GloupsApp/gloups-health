import type { ConversationView } from "@gloups/contracts";
import { gloupsThemes } from "@gloups/ui";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";

import { dayLabel } from "./day-selection";
import {
  ContextAction,
  InferenceObservation,
} from "./inference-context-details";
import { useSyntheticConversation } from "./use-synthetic-conversation";

type Ready = Extract<ConversationView, { state: "ready" }>;

type Exchange = Ready["exchanges"][number];

const styles = StyleSheet.create({
  conversation: { gap: 12 },
  exchange: { gap: 8, paddingVertical: 8 },
  heading: { fontSize: 16, fontWeight: "600" },
  input: { borderRadius: 12, borderWidth: 1, minHeight: 56, padding: 10 },
});

const exchangeMessages = {
  failed: "The answer could not be prepared.",
  insufficient:
    "The available records could not answer this question. Try asking about the evidence in the brief.",
  interrupted: "The answer was interrupted.",
  pending: "Preparing an answer…",
  stopped: "You stopped this answer.",
} satisfies Record<Exclude<Exchange["state"], "answered">, string>;

const notices = {
  account_limit: "You’ve reached today’s synthetic inference limit.",
  changed: "This conversation changed. Review it before trying again.",
  conversation_limit: "This conversation has reached its question limit.",
  global_limit: "The synthetic inference budget has been reached.",
  paused:
    "Synthetic inference is paused. Your saved questions are still available.",
} satisfies Record<NonNullable<Ready["notice"]>, string>;

const SavedExchange = ({
  exchange,
  retry,
  stop,
}: {
  exchange: Exchange;
  retry: (() => void) | undefined;
  stop: (() => void) | undefined;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <View style={styles.exchange}>
      <Text style={{ color: theme.ink }}>You asked</Text>
      <Text selectable style={{ color: theme.ink }}>
        {exchange.question}
      </Text>
      {exchange.state === "answered" ? (
        <>
          <Text style={{ color: theme.muted }}>
            Here are the dated records that support the answer.
          </Text>
          {exchange.observations.map((observation) => (
            <InferenceObservation
              key={observation.kind}
              observation={observation}
              usage="answer"
            />
          ))}
        </>
      ) : (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {exchangeMessages[exchange.state]}
        </Text>
      )}
      {stop !== undefined && (
        <ContextAction label="Stop answer" onPress={stop} />
      )}
      {retry !== undefined && (
        <ContextAction label="Retry answer" onPress={retry} />
      )}
    </View>
  );
};

type ConversationSession = ReturnType<typeof useSyntheticConversation>;

const ConversationQuestions = ({
  ready,
  command,
  send,
}: {
  ready: Ready;
  command: ConversationSession["command"];
  send: ConversationSession["send"];
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const [draft, setDraft] = useState("");
  const pending = ready.exchanges.some(({ state }) => state === "pending");
  const canAsk = !pending && command === undefined;

  const canStop =
    command?.kind !== "sending" || command.change.kind === "question";

  const ask = (question: string) => {
    setDraft("");
    void send({
      generation: ready.generation,
      kind: "question",
      question,
      requestId: randomUUID(),
    });
  };

  const stop = (requestId: string) => {
    void send({ generation: ready.generation, kind: "stop", requestId });
  };

  return (
    <>
      {ready.notice !== null && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {notices[ready.notice]}
        </Text>
      )}
      {ready.exchanges.map((exchange) => {
        const retryable =
          exchange.state === "failed" || exchange.state === "interrupted";

        return (
          <SavedExchange
            exchange={exchange}
            key={exchange.requestId}
            retry={
              canAsk && retryable ? () => ask(exchange.question) : undefined
            }
            stop={
              canStop && exchange.state === "pending"
                ? () => stop(exchange.requestId)
                : undefined
            }
          />
        );
      })}
      {canAsk && (
        <>
          <TextInput
            accessibilityLabel="Follow-up question"
            maxLength={500}
            multiline
            onChangeText={setDraft}
            placeholder="Ask about the dated records"
            placeholderTextColor={theme.muted}
            style={[
              styles.input,
              { borderColor: theme.muted, color: theme.ink },
            ]}
            value={draft}
          />
          {draft.trim() === "" ? (
            <ContextAction
              label="Show the evidence"
              onPress={() => ask("Show the evidence")}
            />
          ) : (
            <ContextAction
              label="Send follow-up question"
              onPress={() => ask(draft.trim())}
            />
          )}
        </>
      )}
    </>
  );
};

const ClearConversation = ({ clear }: { clear: () => void }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const [confirming, setConfirming] = useState(false);

  return confirming ? (
    <>
      <Text style={{ color: theme.muted }}>
        Clear the saved questions and answers for this brief?
      </Text>
      <ContextAction
        label="Confirm clear conversation"
        onPress={() => {
          setConfirming(false);
          clear();
        }}
      />
      <ContextAction
        label="Keep conversation"
        onPress={() => setConfirming(false)}
      />
    </>
  ) : (
    <ContextAction
      label="Clear conversation"
      onPress={() => setConfirming(true)}
    />
  );
};

const ConversationAvailability = ({ view }: { view: ConversationView }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (view.state === "outdated") {
    return (
      <Text style={{ color: theme.muted }}>
        This brief is outdated. Refresh the brief to ask about current records.
      </Text>
    );
  }

  if (view.state !== "ready") {
    return (
      <Text style={{ color: theme.muted }}>
        The conversation is unavailable.
      </Text>
    );
  }

  return null;
};

export const SyntheticConversation = ({
  accountId,
  briefRequestId,
  refreshAccount,
}: {
  accountId: string;
  briefRequestId: string;
  refreshAccount: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  const { command, read, reload, send } = useSyntheticConversation(
    accountId,
    briefRequestId,
    refreshAccount
  );

  const view = read.kind === "ready" ? read.view : null;

  const clearing =
    command?.kind === "sending" && command.change.kind === "clear";

  return (
    <View style={styles.conversation}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.ink }]}
      >
        Daily conversation
      </Text>
      {view !== null && "date" in view && (
        <Text style={{ color: theme.muted }} testID="conversation-date">
          {dayLabel(view)} · Synthetic brief
        </Text>
      )}
      {read.kind === "loading" && (
        <Text style={{ color: theme.muted }}>Loading saved questions…</Text>
      )}
      {read.kind === "failed" && (
        <ContextAction
          label="Reload conversation"
          onPress={() => {
            void reload();
          }}
        />
      )}
      {view !== null && <ConversationAvailability view={view} />}
      {view?.state === "ready" && !clearing && (
        <ConversationQuestions
          command={command}
          key={view.generation}
          ready={view}
          send={send}
        />
      )}
      {command?.kind === "uncertain" && (
        <>
          <Text style={{ color: theme.muted }}>
            The request could not be confirmed.
          </Text>
          <ContextAction
            label="Retry conversation request"
            onPress={() => {
              void send(command.change);
            }}
          />
        </>
      )}
      {view !== null && "generation" in view && !clearing && (
        <ClearConversation
          clear={() => {
            void send({ generation: view.generation, kind: "clear" });
          }}
        />
      )}
    </View>
  );
};
