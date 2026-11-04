import { Tap } from '@/components/Tap';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { Button } from '@/components/Button';

/** The corrections people actually make, in the order they make them. */
const SHORTCUTS = ['Plus grosse portion', 'Plus petite', 'Sans la sauce', '2 parts'];

/**
 * The sentence correction, drawn as a sheet over the meal. It stays in the
 * screen's flow rather than in a modal so the keyboard pushes it up like any
 * other field.
 */
export function CorrectionSheet({ onSubmit, onCancel }: { onSubmit: (text: string) => void; onCancel?: () => void }) {
  const theme = useTheme();
  const [text, setText] = useState('');

  return (
    <View
      style={{
        marginHorizontal: theme.space.sm,
        marginTop: theme.space.sm,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.sheet,
        borderCurve: 'continuous',
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.sm,
        paddingBottom: theme.space.lg,
        gap: theme.space.md,
      }}
    >
      <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center' }}>
        <Text accessibilityRole="header" style={[theme.text.bodyStrong, { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: theme.color.ink }]}>
          Corriger
        </Text>
        {onCancel !== undefined && (
          <Tap onPress={onCancel} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>Annuler</Text>
          </Tap>
        )}
      </View>

      <Text style={[theme.text.label, { fontWeight: '400', color: theme.color.inkSecondary }]}>
        Dis ce qui n&apos;est pas juste, comme à un serveur.
      </Text>

      {/* Two by two: easier to aim at than a row running off the edge. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}>
        {SHORTCUTS.map((shortcut) => (
          <Tap
            key={shortcut}
            onPress={() => onSubmit(shortcut.toLowerCase())}
            style={{
              width: '48%',
              flexGrow: 1,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.color.surface,
              borderRadius: theme.radius.tile,
              borderCurve: 'continuous',
              paddingHorizontal: theme.space.sm,
            }}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.label, { color: theme.color.inkOnSurface }]}>
              {shortcut}
            </Text>
          </Tap>
        ))}
      </View>

      <TextInput
        value={text}
        onChangeText={setText}
        autoFocus
        multiline
        placeholder="en fait l'assiette était bien pleine, et il y avait un naan"
        placeholderTextColor={theme.color.inkSecondary}
        accessibilityLabel="Ta correction"
        style={{
          minHeight: 88,
          backgroundColor: theme.color.surface,
          borderRadius: theme.radius.tile,
          borderCurve: 'continuous',
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: 12,
          ...theme.text.body,
          color: theme.color.ink,
          textAlignVertical: 'top',
        }}
      />

      <Button label="Recalculer" disabled={text.trim().length < 2} onPress={() => onSubmit(text.trim())} />

      <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary }]}>
        Tes corrections affinent les estimations suivantes.
      </Text>
    </View>
  );
}
