import assert from "node:assert/strict";
import nodePath from "node:path";
import { test } from "node:test";

import ts from "typescript";

import { checkArchitecture } from "./architecture-checker.ts";
import type { FeaturePolicy, SourceRole } from "./architecture-policy.ts";

interface FixtureFile {
  code: string;
  role?: SourceRole;
  publicNames?: readonly string[];
  providers?: Readonly<Record<string, readonly string[]>>;
  frameworkModules?: Readonly<Record<string, readonly string[]>>;
  tableOwners?: Readonly<Record<string, string>>;
}

const base = {
  "accounts/resolve-account.service.ts": {
    code: "import type { Person } from '../identity/public.js'; export const resolveAccount = (person: Person) => person.id;",
    role: "operation",
  },
  "identity/person.ts": {
    code: "export interface Person { id: string }",
    role: "model",
  },
  "identity/public.ts": {
    code: "export type { Person } from './person.js';",
    publicNames: ["Person"],
    role: "contract",
  },
} satisfies Readonly<Record<string, FixtureFile>>;

const analyze = (fixture: Readonly<Record<string, FixtureFile>>) => {
  const root = nodePath.resolve("apps/api/src/__architecture_fixture__");

  const sources = new Map(
    Object.entries(fixture).map(([file, entry]) => [
      nodePath.resolve(root, file),
      entry.code,
    ])
  );

  const options: ts.CompilerOptions = {
    experimentalDecorators: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    paths: { "@fixture/*": [nodePath.join(root, "*")] },
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
  };

  const host = ts.createCompilerHost(options);
  const originalSource = host.getSourceFile.bind(host);
  const originalExists = host.fileExists.bind(host);
  const originalRead = host.readFile.bind(host);
  host.fileExists = (file) =>
    sources.has(nodePath.resolve(file)) || originalExists(file);
  host.readFile = (file) =>
    sources.get(nodePath.resolve(file)) ?? originalRead(file);
  host.directoryExists = (directory) =>
    [...sources.keys()].some((file) =>
      file.startsWith(`${nodePath.resolve(directory)}${nodePath.sep}`)
    ) || ts.sys.directoryExists(directory);
  host.getSourceFile = (
    file,
    languageVersion,
    onError,
    shouldCreateNewSourceFile
  ) => {
    const code = sources.get(nodePath.resolve(file));

    return code === undefined
      ? originalSource(
          file,
          languageVersion,
          onError,
          shouldCreateNewSourceFile
        )
      : ts.createSourceFile(
          file,
          code,
          options.target ?? ts.ScriptTarget.ES2022,
          true
        );
  };

  const names = new Set(
    Object.keys(fixture).map((file) => file.split("/")[0] ?? "")
  );

  const features: FeaturePolicy[] = [...names].map((name) => {
    const entries = Object.entries(fixture).filter(([file]) =>
      file.startsWith(`${name}/`)
    );

    return {
      files: Object.fromEntries(
        entries.flatMap(([file, entry]) =>
          entry.role ? [[file.slice(name.length + 1), entry.role]] : []
        )
      ),
      frameworkModules: Object.assign(
        {},
        ...entries.map(([, entry]) => entry.frameworkModules ?? {})
      ),
      name,
      providerExports: Object.assign(
        {},
        ...entries.map(([, entry]) => entry.providers ?? {})
      ),
      publicFiles: Object.fromEntries(
        entries.flatMap(([file, entry]) =>
          entry.publicNames
            ? [[file.slice(name.length + 1), entry.publicNames]]
            : []
        )
      ),
      root: name,
      tableOwners: Object.fromEntries(
        entries.flatMap(([file, entry]) =>
          entry.tableOwners
            ? [[file.slice(name.length + 1), entry.tableOwners]]
            : []
        )
      ),
    };
  });

  const program = ts.createProgram([...sources.keys()], options, host);

  return checkArchitecture({ features, program, resolutionHost: host, root });
};

test("accepts flat feature services and named public business contracts", () => {
  assert.deepEqual(analyze(base), []);
});

test("feature aliases preserve public-contract access", () => {
  assert.deepEqual(
    analyze({
      ...base,
      "accounts/resolve-account.service.ts": {
        code: "import type { Person } from '@fixture/identity/public'; export const resolveAccount = (person: Person) => person.id;",
        role: "operation",
      },
    }),
    []
  );
});

test("feature aliases cannot bypass private feature boundaries", () => {
  const violations = analyze({
    ...base,
    "accounts/resolve-account.service.ts": {
      code: "import type { Person } from '@fixture/identity/person'; export const resolveAccount = (person: Person) => person.id;",
      role: "operation",
    },
  });

  assert.ok(
    violations.some((violation) => violation.rule === "private-import")
  );
});

test("Nest Drizzle injection stays out of controllers", () => {
  const violations = analyze({
    "accounts/controller.ts": {
      code: "import { InjectDrizzle } from '@nestjs/drizzle'; export const inject = InjectDrizzle;",
      role: "transport",
    },
  });

  assert.ok(
    violations.some((violation) => violation.rule === "adapter-access")
  );
});

const fixtureTableOwners = {
  companionDay: "companion",
  gloupsAccount: "accounts",
  rateLimit: "authentication",
};

const tableAccess = {
  "accounts/lock-account.ts": {
    code: "import { gloupsAccount } from '@fixture/database/schema'; export const lockAdmittedAccount = () => gloupsAccount.id;",
    publicNames: ["lockAdmittedAccount"],
    role: "repository",
  },
  "authentication/security.repository.ts": {
    code: "import { rateLimit } from '@fixture/database/schema'; export const enforceLimit = () => rateLimit.id;",
    role: "repository",
  },
  "companion/companion.repository.ts": {
    code: "import { companionDay } from '@fixture/database/schema'; import { pool } from '@fixture/database/public'; import { lockAdmittedAccount } from '@fixture/accounts/lock-account'; export const adapter = { companionDay, pool, lockAdmittedAccount };",
    role: "repository",
  },
  "database/private-table.ts": {
    code: "export const rateLimit = { id: 'key' };",
    role: "integration",
  },
  "database/public.ts": {
    code: "export const pool = Symbol('pool');",
    publicNames: ["pool"],
    role: "integration",
  },
  "database/schema.ts": {
    code: "export { rateLimit } from './private-table.js'; export const companionDay = { id: 'date' }; export const gloupsAccount = { id: 'uuid' };",
    publicNames: Object.keys(fixtureTableOwners),
    role: "integration",
    tableOwners: fixtureTableOwners,
  },
} satisfies Readonly<Record<string, FixtureFile>>;

test("allows owning adapters to use tables and other adapters to use the pool and account lock", () => {
  assert.deepEqual(analyze(tableAccess), []);
});

test("restricts table imports to owning adapters even through aliases and module namespaces", () => {
  const violations = analyze({
    ...tableAccess,
    "accounts/controller.ts": {
      code: "import { gloupsAccount } from '@fixture/database/schema'; export const account = gloupsAccount;",
      role: "transport",
    },
    "accounts/foreign-table.repository.ts": {
      code: "import { companionDay } from '@fixture/database/schema'; export const read = () => companionDay.id;",
      role: "repository",
    },
    "accounts/table-barrel.ts": {
      code: "export { account } from './table.js'; export { accountTables } from './table-namespace.js';",
      publicNames: ["account", "accountTables"],
      role: "repository",
    },
    "accounts/table-namespace.ts": {
      code: "export * as accountTables from './table.js';",
      role: "repository",
    },
    "accounts/table-values.ts": {
      code: `
        import { gloupsAccount } from '@fixture/database/schema';
        const tables: { gloupsAccount: typeof gloupsAccount } = { gloupsAccount };
        export const account = gloupsAccount;
        export const [arrayValue] = [gloupsAccount];
        export const bracket = tables["gloupsAccount"];
        export const { gloupsAccount: destructured } = tables;
        export const member = tables.gloupsAccount;
        export const { other, ...rest } = { other: 0, gloupsAccount };
        export const schema = { tables: { ...tables } };
        export default (gloupsAccount);
      `,
      publicNames: [
        "account",
        "arrayValue",
        "bracket",
        "default",
        "destructured",
        "member",
        "other",
        "rest",
        "schema",
      ],
      role: "repository",
    },
    "accounts/table.ts": {
      code: "export { gloupsAccount as account } from '@fixture/database/schema';",
      role: "repository",
    },
    "companion/aliased.repository.ts": {
      code: "import { account as table } from '@fixture/accounts/table-barrel'; export const read = () => table.id;",
      role: "repository",
    },
    "companion/array-value.repository.ts": {
      code: "import { arrayValue } from '@fixture/accounts/table-values'; export const read = () => arrayValue.id;",
      role: "repository",
    },
    "companion/bracket-value.repository.ts": {
      code: "import { bracket } from '@fixture/accounts/table-values'; export const read = () => bracket.id;",
      role: "repository",
    },
    "companion/default-value.repository.ts": {
      code: "import account from '@fixture/accounts/table-values'; export const read = () => account.id;",
      role: "repository",
    },
    "companion/destructured.repository.ts": {
      code: "import { destructured } from '@fixture/accounts/table-values'; export const read = () => destructured.id;",
      role: "repository",
    },
    "companion/direct.repository.ts": {
      code: "import { gloupsAccount } from '@fixture/database/schema'; export const read = () => gloupsAccount.id;",
      role: "repository",
    },
    "companion/dynamic.repository.ts": {
      code: "export const load = () => import('@fixture/database/schema');",
      role: "repository",
    },
    "companion/import-equals.repository.ts": {
      code: "import schema = require('@fixture/database/schema'); export const read = () => schema.gloupsAccount.id;",
      role: "repository",
    },
    "companion/member-value.repository.ts": {
      code: "import { member } from '@fixture/accounts/table-values'; export const read = () => member.id;",
      role: "repository",
    },
    "companion/namespace.repository.ts": {
      code: "import * as barrel from '@fixture/accounts/table-barrel'; export const read = () => barrel.accountTables.account.id;",
      role: "repository",
    },
    "companion/nested-namespace.repository.ts": {
      code: "import { accountTables } from '@fixture/accounts/table-barrel'; export const read = () => accountTables.account.id;",
      role: "repository",
    },
    "companion/object-value.repository.ts": {
      code: "import { schema } from '@fixture/accounts/table-values'; export const read = () => schema.tables.gloupsAccount.id;",
      role: "repository",
    },
    "companion/private-table.repository.ts": {
      code: "import { rateLimit as table } from '@fixture/database/private-table'; export const read = () => table.id;",
      role: "repository",
    },
    "companion/re-export.repository.ts": {
      code: "export { gloupsAccount as table } from '@fixture/database/schema';",
      role: "repository",
    },
    "companion/rest-value.repository.ts": {
      code: "import { rest } from '@fixture/accounts/table-values'; export const read = () => rest.gloupsAccount.id;",
      role: "repository",
    },
    "companion/type.repository.ts": {
      code: "export type Identifier = typeof import('@fixture/database/schema').gloupsAccount.id;",
      role: "repository",
    },
    "companion/value-alias.repository.ts": {
      code: "import { account } from '@fixture/accounts/table-values'; export const read = () => account.id;",
      role: "repository",
    },
  });

  assert.deepEqual(
    [
      ...new Set(
        violations
          .filter(({ rule }) => rule === "table-ownership")
          .map(({ file }) => file)
      ),
    ].toSorted(),
    [
      "accounts/controller.ts",
      "accounts/foreign-table.repository.ts",
      "companion/aliased.repository.ts",
      "companion/array-value.repository.ts",
      "companion/bracket-value.repository.ts",
      "companion/default-value.repository.ts",
      "companion/destructured.repository.ts",
      "companion/direct.repository.ts",
      "companion/dynamic.repository.ts",
      "companion/import-equals.repository.ts",
      "companion/member-value.repository.ts",
      "companion/namespace.repository.ts",
      "companion/nested-namespace.repository.ts",
      "companion/object-value.repository.ts",
      "companion/private-table.repository.ts",
      "companion/re-export.repository.ts",
      "companion/rest-value.repository.ts",
      "companion/type.repository.ts",
      "companion/value-alias.repository.ts",
    ]
  );
});

test("reports table policy entries with a missing table or unknown owning feature", () => {
  const violations = analyze({
    ...tableAccess,
    "database/schema.ts": {
      ...tableAccess["database/schema.ts"],
      tableOwners: { gloupsAccount: "unknown", missingTable: "accounts" },
    },
  });

  assert.deepEqual(
    violations.map(({ file, rule }) => [file, rule]),
    [
      ["database/schema.ts", "policy"],
      ["database/schema.ts", "policy"],
    ]
  );
});

test("requires each new public schema export to have an owning feature", () => {
  const schema = tableAccess["database/schema.ts"];

  const violations = analyze({
    ...tableAccess,
    "database/schema.ts": {
      ...schema,
      code: `${schema.code} export const newTable = { id: 'unassigned' };`,
    },
  });

  assert.deepEqual(
    violations.map(({ file, rule }) => [file, rule]),
    [["database/schema.ts", "public-contract"]]
  );
});

test("transport can import the named Reflector metadata helper with an alias", () => {
  assert.deepEqual(
    analyze({
      "accounts/metadata.decorator.ts": {
        code: "import { Reflector as Metadata } from '@nestjs/core'; export const Policy = Metadata.createDecorator();",
        role: "transport",
      },
      "accounts/public.decorator.ts": {
        code: "import { Reflector } from '@nestjs/core'; export const Public = Reflector.createDecorator();",
        role: "transport",
      },
    }),
    []
  );
});

test("keeps Swagger decorators at the HTTP boundary", () => {
  const violations = analyze({
    "accounts/controller.ts": {
      code: "import { ApiOperation } from '@nestjs/swagger'; export const document = ApiOperation;",
      role: "transport",
    },
    "accounts/model.ts": {
      code: "import { ApiOperation } from '@nestjs/swagger'; export const document = ApiOperation;",
      role: "model",
    },
    "accounts/query-handler.ts": {
      code: "import { ApiOperation } from '@nestjs/swagger'; export const document = ApiOperation;",
      role: "query-handler",
    },
  });

  assert.deepEqual(
    violations.map(({ file, rule }) => [file, rule]).toSorted(),
    [
      ["accounts/model.ts", "plain-dependency"],
      ["accounts/query-handler.ts", "adapter-access"],
    ]
  );
});

test("accepts a plain query depending only on a read port", () => {
  assert.deepEqual(
    analyze({
      "accounts/read.ts": {
        code: "import type { Reader } from './reader.js'; export const read = (reader: Reader) => reader.find();",
        role: "query",
      },
      "accounts/reader.ts": {
        code: "export interface Reader { find(): string }",
        role: "read-port",
      },
    }),
    []
  );
});

test("accepts thin Nest CQRS handlers around plain operations", () => {
  assert.deepEqual(
    analyze({
      "accounts/handler.ts": {
        code: "import { CommandHandler } from '@nestjs/cqrs'; import { Message } from './message.js'; import { execute } from './operation.js'; @CommandHandler(Message) export class Handler { execute() { return execute(); } }",
        role: "handler",
      },
      "accounts/message.ts": {
        code: "export class Message {}",
        role: "message",
      },
      "accounts/operation.ts": {
        code: "export const execute = () => 'done';",
        role: "operation",
      },
    }),
    []
  );
});

test("accepts typed Nest messages and handlers that use owned ports", () => {
  assert.deepEqual(
    analyze({
      "accounts/command-handler.ts": {
        code: "import { randomUUID } from 'node:crypto'; export const candidateId = () => randomUUID();",
        role: "handler",
      },
      "companion/command-handler.ts": {
        code: "import { createHash } from 'node:crypto'; import { CommandHandler } from '@nestjs/cqrs'; import { Apply } from './command.js'; import { Writer } from './writer.js'; @CommandHandler(Apply) export class Handler { constructor(private writer: Writer) {} execute() { return this.writer.save(createHash('sha256').digest('hex')); } }",
        role: "handler",
      },
      "companion/command.ts": {
        code: "import { Command } from '@nestjs/cqrs'; export class Apply extends Command<string> {}",
        role: "cqrs-message",
      },
      "companion/query-handler.ts": {
        code: "import { Inject } from '@nestjs/common'; import { QueryHandler } from '@nestjs/cqrs'; import { Read } from './query.js'; import { Reader } from './reader.js'; @QueryHandler(Read) export class Handler { constructor(@Inject(Reader) private reader: Reader) {} execute() { return this.reader.find(); } }",
        role: "query-handler",
      },
      "companion/query.ts": {
        code: "import { Query as ReadQuery } from '@nestjs/cqrs'; export class Read extends ReadQuery<string> {}",
        role: "cqrs-message",
      },
      "companion/reader.ts": {
        code: "export abstract class Reader { abstract find(): string; }",
        role: "read-port",
      },
      "companion/writer.ts": {
        code: "export abstract class Writer { abstract save(value: string): string; }",
        role: "port",
      },
    }),
    []
  );
});

test("keeps typed dispatch outside the domain and query handlers on read ports", () => {
  const violations = analyze({
    "companion/domain.ts": {
      code: "import { Read } from './query.js'; export const message = Read;",
      role: "model",
    },
    "companion/public.ts": {
      code: "export { Writer as WritePort } from './writer.js';",
      publicNames: ["WritePort"],
      role: "contract",
    },
    "companion/query-handler.ts": {
      code: "import { randomUUID } from 'node:crypto'; import { CommandBus as Bus } from '@nestjs/cqrs'; import { WritePort } from './public.js'; import { Writer } from './writer.js'; export const dependencies = [randomUUID, Bus, WritePort, Writer];",
      role: "query-handler",
    },
    "companion/query.ts": {
      code: "import { Query, QueryBus } from '@nestjs/cqrs'; export class Read extends Query<void> {} export const bus = QueryBus;",
      role: "cqrs-message",
    },
    "companion/writer.ts": {
      code: "export abstract class Writer { abstract save(): void; }",
      role: "port",
    },
  });

  assert.deepEqual(
    violations.map(({ file, rule }) => [file, rule]).toSorted(),
    [
      ["companion/domain.ts", "plain-dependency"],
      ["companion/query-handler.ts", "adapter-access"],
      ["companion/query-handler.ts", "adapter-access"],
      ["companion/query-handler.ts", "plain-dependency"],
      ["companion/query-handler.ts", "plain-dependency"],
      ["companion/query.ts", "adapter-access"],
    ]
  );
});

test("accepts an explicitly approved CQRS framework module", () => {
  assert.deepEqual(
    analyze({
      "accounts/module.ts": {
        code: "import { Module } from '@nestjs/common'; import { CqrsModule } from '@nestjs/cqrs'; @Module({imports: [CqrsModule.forRoot()]}) export class AccountsModule {}",
        frameworkModules: { "@nestjs/cqrs": ["CqrsModule"] },
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    }),
    []
  );
});

test("Nest metadata resolves namespace access to renamed decorator re-exports", () => {
  assert.deepEqual(
    analyze({
      "accounts/decorators.ts": {
        code: "export { Module as Register } from '@nestjs/common';",
        role: "wiring",
      },
      "accounts/dependency.ts": {
        code: "import { Module } from '@nestjs/common'; @Module({}) export class Dependency {}",
        providers: { Dependency: [] },
        role: "wiring",
      },
      "accounts/module.ts": {
        code: "import * as Nest from './decorators.js'; import * as Modules from './dependency.js'; @Nest.Register({imports: [Modules.Dependency]}) export class AccountsModule {}",
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    }),
    []
  );
});

test("Nest metadata resolves default export aliases reached through a namespace", () => {
  const violations = analyze({
    "accounts/a.ts": {
      code: "import { Module } from '@nestjs/common'; import * as Dependencies from './b.js'; @Module({imports: [Dependencies.default]}) export class A {}",
      providers: { A: [] },
      role: "wiring",
    },
    "accounts/b.ts": {
      code: "import { Module } from '@nestjs/common'; import { A } from './a.js'; @Module({imports: [A]}) class B {} export default B;",
      providers: { B: [] },
      role: "wiring",
    },
  });

  assert.ok(
    violations.some((violation) => violation.rule === "module-cycle"),
    JSON.stringify(violations)
  );
});

test("default export values remain concrete when they are not aliases", () => {
  const violations = analyze({
    "accounts/dependency.ts": {
      code: "export default 42;",
      role: "wiring",
    },
    "accounts/module.ts": {
      code: "import { Module } from '@nestjs/common'; import * as Dependency from './dependency.js'; @Module({imports: [Dependency.default]}) export class AccountsModule {}",
      providers: { AccountsModule: [] },
      role: "wiring",
    },
  });

  assert.deepEqual(
    violations.map(({ rule }) => rule),
    ["module-import"]
  );
});

const forbidden: readonly {
  name: string;
  rule: string;
  files: Readonly<Record<string, FixtureFile>>;
}[] = [
  {
    files: {
      "accounts/public.decorator.ts": {
        code: "import { Reflector, ModuleRef } from '@nestjs/core'; export const metadata = [Reflector, ModuleRef];",
        role: "transport",
      },
    },
    name: "core provider imports mixed with Reflector in transport",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/public.decorator.ts": {
        code: "import * as Core from '@nestjs/core'; export const metadata = Core.Reflector;",
        role: "transport",
      },
    },
    name: "namespace core imports in transport",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/public.decorator.ts": {
        code: "import Core, { Reflector } from '@nestjs/core'; export const metadata = [Core, Reflector];",
        role: "transport",
      },
    },
    name: "default core imports alongside Reflector in transport",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/public.decorator.ts": {
        code: "import { ModuleRef as Reflector } from '@nestjs/core'; export const metadata = Reflector;",
        role: "transport",
      },
    },
    name: "core provider imports disguised as Reflector in transport",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/public.decorator.ts": {
        code: "import { Reflector } from '@nestjs/core/services/reflector.service'; export const metadata = Reflector;",
        role: "transport",
      },
    },
    name: "internal core subpath imports in transport",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/model.ts": {
        code: "import { Reflector } from '@nestjs/core'; export const metadata = Reflector;",
        role: "model",
      },
    },
    name: "Reflector imports in plain models",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/handler.ts": {
        code: "import { Reflector } from '@nestjs/core'; export const metadata = Reflector;",
        role: "handler",
      },
    },
    name: "Reflector imports in CQRS handlers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/read.service.ts": {
        code: "import type { Writer } from './writer.js'; export const read = (writer: Writer) => writer.save();",
        role: "query",
      },
      "accounts/writer.ts": {
        code: "export interface Writer { save(): void }",
        role: "port",
      },
    },
    name: "write ports in query operations",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/read.service.ts": {
        code: "import { write } from './write.js'; export const read = write;",
        role: "query",
      },
      "accounts/write.ts": {
        code: "export const write = () => {};",
        role: "operation",
      },
    },
    name: "write operations in query operations",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/message.ts": {
        code: "import { Command } from '@nestjs/cqrs'; export class Message extends Command<void> {}",
        role: "message",
      },
    },
    name: "Nest base classes in plain CQRS messages",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/query.ts": {
        code: "import { CommandBus } from '@nestjs/cqrs'; export const bus = CommandBus;",
        role: "query",
      },
    },
    name: "bus access in plain query services",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/handler.ts": {
        code: "import { eq } from 'drizzle-orm'; export const compare = eq;",
        role: "handler",
      },
    },
    name: "ORM access in CQRS handlers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/handler.ts": {
        code: "import { repository } from './repository.js'; export const handle = repository;",
        role: "handler",
      },
      "accounts/repository.ts": {
        code: "export const repository = {};",
        role: "repository",
      },
    },
    name: "direct repository access in CQRS handlers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/module.ts": {
        code: "import { Module } from '@nestjs/common'; import { CqrsModule } from '@nestjs/cqrs'; @Module({imports: [CqrsModule.forRoot()]}) export class AccountsModule {}",
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    },
    name: "unapproved framework modules",
    rule: "module-import",
  },
  {
    files: {
      ...base,
      "accounts/resolve-account.service.ts": {
        code: "import type { Person } from '../identity/person.js'; export const id = (person: Person) => person.id;",
        role: "operation",
      },
    },
    name: "private cross-feature imports",
    rule: "private-import",
  },
  {
    files: {
      "accounts/integrations/some.service.ts": {
        code: "import { betterAuth } from 'better-auth'; export const auth = betterAuth({});",
        role: "operation",
      },
    },
    name: "SDK imports in a plain service despite an integrations folder",
    rule: "plain-dependency",
  },
  {
    files: {
      ...base,
      "identity/person.ts": {
        code: "export type { BetterAuthOptions as Person } from 'better-auth';",
        role: "integration",
      },
    },
    name: "SDK types laundered through a public barrel",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/accounts.controller.ts": {
        code: "import { eq } from 'drizzle-orm'; export const compare = eq;",
        role: "transport",
      },
    },
    name: "ORM access in controllers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/accounts.controller.ts": {
        code: "import { Resend } from 'resend'; export const provider = Resend;",
        role: "transport",
      },
    },
    name: "unknown provider dependencies in controllers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/accounts.controller.ts": {
        code: "import { query } from './repository.js'; export const read = query;",
        role: "transport",
      },
      "accounts/repository.ts": {
        code: "export const query = () => 1;",
        role: "repository",
      },
    },
    name: "direct repository access from a controller",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/resolve-account.service.ts": {
        code: "export const read = () => fetch('https://example.test');",
        role: "operation",
      },
    },
    name: "HTTP calls bypassing an owned business port",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/a.ts": {
        code: "import type { B } from './b.js'; export interface A { value: B }",
        role: "model",
      },
      "accounts/b.ts": {
        code: "import type { A } from './a.js'; export interface B { value: A }",
        role: "model",
      },
    },
    name: "type-only source cycles",
    rule: "source-cycle",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module, forwardRef } from '@nestjs/common'; @Module({imports:[forwardRef(() => B)]}) class A {} @Module({imports:[forwardRef(() => A)]}) class B {}",
        providers: { A: [], B: [] },
        role: "wiring",
      },
    },
    name: "same-file Nest cycles hidden behind forwardRef",
    rule: "module-cycle",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module, forwardRef } from '@nestjs/common'; import type { DynamicModule } from '@nestjs/common'; @Module({}) class A { static register(dependency: DynamicModule): DynamicModule { return { module: A, imports: [dependency] }; } } @Module({imports:[forwardRef(() => A)]}) class B {} export const runtime = A.register({ module: B });",
        providers: { A: [], B: [] },
        role: "wiring",
      },
    },
    name: "dynamic Nest cycles passed through factory parameters",
    rule: "module-cycle",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module } from '@nestjs/common'; const SDK_ENGINE = Symbol('sdk'); @Module({providers:[{provide: SDK_ENGINE, useValue: {}}], exports:[SDK_ENGINE]}) class AccountsModule {}",
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    },
    name: "unapproved SDK provider exports",
    rule: "provider-export",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module } from '@nestjs/common'; @Module({}) class PrivateModule {} @Module({imports:[PrivateModule], exports:[PrivateModule]}) class AccountsModule {}",
        providers: { AccountsModule: ["PrivateModule"], PrivateModule: [] },
        role: "wiring",
      },
    },
    name: "whole-module re-exports",
    rule: "provider-export",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module, Global } from '@nestjs/common'; @Global() @Module({}) class AccountsModule {}",
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    },
    name: "globally injectable feature modules",
    rule: "global-module",
  },
  {
    files: {
      "accounts/provider.ts": {
        code: "const name = 'better-auth'; export const provider = import(name);",
        role: "integration",
      },
    },
    name: "computed dependency loading",
    rule: "dynamic-import",
  },
  {
    files: { "accounts/unknown.ts": { code: "export const unknown = 1;" } },
    name: "unclassified source files",
    rule: "unclassified-source",
  },
  {
    files: {
      ...base,
      "identity/public.ts": {
        code: "export * from './person.js';",
        publicNames: ["Person"],
        role: "contract",
      },
    },
    name: "wildcard public contracts",
    rule: "public-contract",
  },
  {
    files: {
      ...base,
      "accounts/resolve-account.service.ts": {
        code: "import type * as Identity from '../identity/public.js'; export type Owner = Identity.Person;",
        role: "operation",
      },
    },
    name: "namespace access to public contracts from business code",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/resolve-account.service.ts": {
        code: "export const request = new Request('https://example.test');",
        role: "operation",
      },
    },
    name: "transport objects inside plain operations",
    rule: "plain-dependency",
  },
  {
    files: {
      "accounts/accounts.module.ts": {
        code: "import { Module } from '@nestjs/common'; const hidden = { exports: [] }; @Module({...hidden}) class AccountsModule {}",
        providers: { AccountsModule: [] },
        role: "wiring",
      },
    },
    name: "opaque spreads in Nest metadata",
    rule: "module-import",
  },
  {
    files: {
      ...base,
      "accounts/accounts.controller.ts": {
        code: "import { Person } from '../identity/public.js'; export const read = Person;",
        role: "transport",
      },
      "identity/person.ts": {
        code: "export const Person = () => 1;",
        role: "integration",
      },
    },
    name: "adapter factories laundered through public contracts into controllers",
    rule: "adapter-access",
  },
  {
    files: {
      "accounts/resolve-account.service.ts": {
        code: "export const read = () => globalThis.fetch('https://example.test');",
        role: "operation",
      },
    },
    name: "HTTP access through globalThis in business operations",
    rule: "plain-dependency",
  },
];

for (const fixture of forbidden) {
  test(`rejects ${fixture.name}`, () => {
    const violations = analyze(fixture.files);
    assert.ok(
      violations.some((entry) => entry.rule === fixture.rule),
      JSON.stringify(violations)
    );
  });
}

test("permits a reviewed integration and a narrow provider export", () => {
  assert.deepEqual(
    analyze({
      "authentication/authentication.module.ts": {
        code: "import { Module } from '@nestjs/common'; const SESSIONS = Symbol('sessions'); @Module({providers:[{provide:SESSIONS,useValue:{}}],exports:[SESSIONS]}) export class AuthenticationModule {}",
        providers: { AuthenticationModule: ["SESSIONS"] },
        role: "wiring",
      },
      "authentication/integrations/auth.ts": {
        code: "import { betterAuth } from 'better-auth'; export const create = betterAuth;",
        role: "integration",
      },
    }),
    []
  );
});

test("business names can overlap transport names without creating a dependency", () => {
  assert.deepEqual(
    analyze({
      "accounts/request.ts": { code: "export class Request {}", role: "model" },
      "accounts/resolve-account.service.ts": {
        code: "import { Request } from './request.js'; export const request = new Request();",
        role: "operation",
      },
    }),
    []
  );
});
