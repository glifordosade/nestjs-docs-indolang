### Membangun backend SaaS multi-tenant di Node.js

Bangun backend SaaS multi-tenant di Node.js dengan NestJS dan PostgreSQL: organisasi, peran, undangan email, dan setiap query dibatasi ke tenant-nya.

Aplikasi ini memiliki organisasi yang dibuat dan diikuti oleh pengguna, anggota dengan peran owner, admin, dan member, serta proyek yang dimiliki oleh satu organisasi dan tidak dapat dilihat oleh siapa pun di luar organisasi tersebut. Backend multi-tenant adalah CRUD biasa dengan satu aturan yang tidak boleh dilanggar: sebuah request hanya boleh menyentuh data dari tenant-nya sendiri. Tutorial ini membahas aturan tersebut secara mendalam, serta beberapa bagian yang membutuhkan lebih dari sekadar klausa `WHERE` untuk menerapkannya dengan benar: undangan, perubahan peran, dan pemilik terakhir dari sebuah organisasi.

Pada akhir tutorial ini, API akan:

- Mengambil organisasi dari route, seperti pada `/orgs/:orgId/projects`, dan memeriksa keanggotaan pemanggil satu kali per request, di dalam sebuah guard yang merespons 404 kepada siapa pun yang bukan anggota.
- Menempatkan id organisasi di dalam klausa `WHERE` pada setiap query, sehingga id dari tenant lain tidak menemukan apa pun.
- Mengundang orang melalui email dengan [`@nestjs/mail`](/application/mail), melalui tautan yang hanya berlaku sekali, dan hanya untuk alamat email tujuan.
- Mengubah peran dan menghapus anggota dengan pernyataan kondisional, sehingga sebuah organisasi tidak pernah kehilangan pemilik terakhirnya, bahkan ketika dua pemilik mengundurkan diri pada saat yang bersamaan.
- Mencatat setiap perubahan pada anggota dan undangan organisasi, serta setiap proyek yang dihapus, di dalam audit log, dalam transaksi yang sama dengan perubahannya.
- Membangun service proyek satu kali per organisasi, di dalam sub-tree DI yang durable, dengan id organisasi yang ditetapkan saat dibuat.
- Membuktikan batasan tenant dan aturan pemilik terakhir dalam pengujian terhadap PostgreSQL.

Tutorial ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang mengautentikasi pengguna dengan access token dan refresh token, memvalidasi request dengan Zod, serta menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan kembali bagian-bagian tersebut.

Berikut adalah endpoint-endpoint tersebut, beserta bagian yang menambahkannya:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/multi-tenant-saas#mulai-dari-api-jwt) |
| `POST /orgs`, `GET /orgs`, `GET /orgs/:orgId/audit-events` | [Membuat organisasi](/tutorials/multi-tenant-saas#membuat-organisasi) |
| `GET /orgs/:orgId/projects`, `POST /orgs/:orgId/projects`, `GET /orgs/:orgId/projects/:projectId`, `DELETE /orgs/:orgId/projects/:projectId` | [Batasi setiap query ke organisasi](/tutorials/multi-tenant-saas#batasi-setiap-query-ke-organisasi) |
| `GET /orgs/:orgId/members`, `PATCH /orgs/:orgId/members/:userId`, `DELETE /orgs/:orgId/members/:userId` | [Jangan pernah kehilangan pemilik terakhir](/tutorials/multi-tenant-saas#jangan-pernah-kehilangan-owner-terakhir) |
| `POST /orgs/:orgId/invitations`, `POST /invitations/accept` | [Mengundang anggota melalui email](/tutorials/multi-tenant-saas#undang-anggota-melalui-email) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-multi-tenant-saas](https://github.com/nestjs/example-multi-tenant-saas), lengkap dengan pengujian dan workflow CI.

#### Mulai dari API JWT

Buat proyek, lalu instal semua yang digunakan dalam tutorial ini. Package yang diperlukan adalah package dari tutorial JWT ditambah `@nestjs/mail`:

```bash
$ npm i -g @nestjs/cli
$ nest new saas-api --minimal
$ cd saas-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/mail @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Selanjutnya, ambil berkas-berkas berikut dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt) apa adanya:

- `src/main.ts`, `drizzle.config.ts`, dan `vitest.config.e2e.ts`
- seluruh isi di dalam `src/auth/`, `src/users/`, dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Abaikan `src/notes/` dan folder `drizzle/` dari tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri, di bagian berikutnya. Ganti penyebutan notes menjadi nama aplikasi baru di tempat yang relevan: `realm` pada `JwtAuth` dan judul dokumen OpenAPI di `main.ts`. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Jalankan server PostgreSQL dengan database khusus untuk aplikasi ini:

```bash
$ docker run -d --name saas-db -e POSTGRES_PASSWORD=saas -e POSTGRES_DB=saas -p 5432:5432 postgres:17
```

Tambahkan URL database tersebut dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT:

```bash
DATABASE_URL=postgres://postgres:saas@localhost:5432/saas
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Email undangan akan menautkan ke frontend Anda, sehingga konfigurasi memerlukan alamatnya:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  // Signs the access tokens: at least 32 bytes.
  JWT_SECRET: z.string().min(32),
  // The browser origins allowed to call the API, comma-separated. None by default.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
  // Where the frontend lives: invitation links point there.
  APP_URL: z.url().default('http://localhost:5173'),
});

export type Env = z.infer<typeof envSchema>;
```

Root module menggunakan yang berasal dari tutorial JWT, ditambah feature module dari tutorial ini, module mail yang dijelaskan pada [Mengundang anggota melalui email](/tutorials/multi-tenant-saas#undang-anggota-melalui-email), serta strategi untuk durable provider yang dijelaskan pada [Memberi setiap organisasi sub-tree DI sendiri](/tutorials/multi-tenant-saas#berikan-setiap-organisasi-sub-tree-di-sendiri):

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe, type OnModuleInit } from '@nestjs/common';
import { APP_GUARD, APP_PIPE, ContextIdFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { DrizzleModule } from '@nestjs/drizzle';
import { LogMailTransport, MailModule } from '@nestjs/mail';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { OrganizationContextIdStrategy } from './tenancy/organization-context-id.strategy.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'saas-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'saas-api',
          audience: 'saas-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    MailModule.forRoot({
      // Development: logs each mail, its links included, instead of sending it.
      transport: new LogMailTransport(),
      from: 'SaaS API <no-reply@example.com>',
    }),
    ThrottlerModule.forRoot([
      // Per IP address, on every route.
      { name: 'default', ttl: minutes(1), limit: 100 },
      // Per email and IP address, wherever the request body names an account.
      {
        name: 'account',
        ttl: minutes(15),
        limit: 5,
        skipIf: (context) => !accountEmail(context.switchToHttp().getRequest()),
        getTracker: (req) => `${accountEmail(req)}|${normalizeIp(req.ip)}`,
      },
    ]),
    UsersModule,
    AuthModule,
    OrganizationsModule,
    ProjectsModule,
    InvitationsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements OnModuleInit {
  onModuleInit() {
    // Before the first request: one DI sub-tree per organization, for durable providers.
    ContextIdFactory.apply(new OrganizationContextIdStrategy());
  }
}
```

#### Merancang schema

Berikut keseluruhan schema dalam satu berkas. Pengguna dan refresh token menggunakan yang berasal dari tutorial JWT:

```typescript
@@filename(src/database/schema)
import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

// Who belongs to which organization, and as what.
export const memberships = pgTable(
  'memberships',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'admin', 'member'] }).notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    // What the guard looks up on every request.
    primaryKey({ columns: [table.orgId, table.userId] }),
    // "My organizations".
    index('memberships_user_id_idx').on(table.userId),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role', { enum: ['admin', 'member'] }).notNull(),
    // The SHA-256 of the token in the link: a copy of this table invites nobody.
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  // One open invitation per address and organization: inviting again replaces it.
  (table) => [unique('invitations_org_id_email_key').on(table.orgId, table.email)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (table) => [index('projects_org_id_created_at_idx').on(table.orgId, table.createdAt)],
);

// Who changed what, written in the same transaction as the change.
export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('audit_events_org_id_created_at_idx').on(table.orgId, table.createdAt)],
);

// What @nestjs/authentication keeps for refresh tokens, stored by their SHA-256.
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    familyExpiresAt: at('family_expires_at').notNull(),
    usedAt: at('used_at'),
    // A family is revoked when any of its tokens is.
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);

export type Role = (typeof memberships.$inferSelect)['role'];
export type Project = typeof projects.$inferSelect;
```

- **Keanggotaan memiliki kunci berupa organisasi dan pengguna.** Guard di bagian berikutnya mencarinya pada setiap request, sehingga pembacaan tersebut menggunakan primary key. Seorang pengguna tidak dapat tergabung dalam satu organisasi dua kali.
- **Setiap tabel milik tenant memiliki `org_id`, dan indeksnya dimulai dengan kolom tersebut.** Setiap query pada tabel-tabel itu memfilter berdasarkan kolom tersebut, sehingga setiap query dapat memanfaatkan indeks.
- **Undangan menyimpan hash dari token-nya**, seperti halnya refresh token pada tutorial JWT. Seseorang yang membaca tabel tersebut, atau cadangannya, tidak dapat menerima undangan menggunakan data yang ditemukannya di sana.
- **Audit log adalah tabel seperti tabel lainnya**, yang ditulis oleh transaksi yang sama dengan perubahan yang dicatatnya.
- **Penghapusan organisasi akan melakukan cascade** ke keanggotaan, proyek, undangan, dan audit event miliknya. Tidak ada bagian dalam tutorial ini yang menghapus organisasi, tetapi saat Anda menambahkannya nanti, tidak ada data tenant yang tertinggal.

Buat migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=saas
$ npx drizzle-kit migrate
```

#### Menentukan organisasi dari route

Setiap route milik sebuah organisasi menyertakan id-nya pada path: `/orgs/:orgId/projects`, `/orgs/:orgId/members`. Sebelum salah satu route tersebut dijalankan, ada mekanisme yang harus menjawab dua pertanyaan: apakah pengguna yang sudah masuk merupakan anggota dari organisasi tersebut, dan apakah perannya memadai untuk route ini? Sebuah [guard](/guards) menjawab keduanya dengan satu query, lalu menyimpan jawabannya pada request untuk digunakan oleh handler.

Berikut tipe keanggotaan, serta dua decorator pendamping guard. `@MinRole()` mendeklarasikan peran terendah yang diterima oleh sebuah route, sebagaimana dijelaskan pada [Mengatur peran per handler](/guards#mengatur-role-per-handler), dan `@CurrentMembership()` adalah [param decorator](/custom-decorators#param-decorator) yang menginjeksi data yang dimuat oleh guard:

```typescript
@@filename(src/organizations/membership)
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '../database/schema.js';

export type { Role };

/** The signed-in user's membership in the organization of the route. */
export interface Membership {
  orgId: string;
  userId: string;
  role: Role;
}

/** The lowest role a route accepts: `@MinRole('admin')` lets admins and owners in. */
export const MinRole = Reflector.createDecorator<Role>();

/** The membership that `OrganizationGuard` loaded for this request. */
export const CurrentMembership = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Membership => context.switchToHttp().getRequest().membership,
);
```

Guard akan mencari keanggotaan berdasarkan `:orgId` dari route, memeriksa peran yang diminta oleh route tersebut, dan menyimpan keanggotaan pada request:

```typescript
@@filename(src/organizations/organization.guard)
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { memberships } from '../database/schema.js';
import type { User } from '../users/user.js';
import { MinRole, type Membership, type Role } from './membership.js';

const rank: Record<Role, number> = { member: 1, admin: 2, owner: 3 };
const uuid = z.uuid();

/** Resolves `:orgId` to the signed-in user's membership, once per request. */
@Injectable()
export class OrganizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectDrizzle() private readonly db: NodePgDatabase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ params: { orgId?: string }; user: User; membership?: Membership }>();
    const orgId = request.params.orgId;
    // Guards run before pipes, so the id isn't validated yet.
    if (!uuid.safeParse(orgId).success) {
      throw notFound();
    }
    const [membership] = await this.db
      .select({ orgId: memberships.orgId, userId: memberships.userId, role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId!), eq(memberships.userId, request.user.id)));
    // Not a member: the organization might as well not exist.
    if (!membership) {
      throw notFound();
    }
    const required = this.reflector.getAllAndOverride(MinRole, [context.getHandler(), context.getClass()]) ?? 'member';
    if (rank[membership.role] < rank[required]) {
      throw new ForbiddenException(`Requires the ${required} role`);
    }
    request.membership = membership;
    return true;
  }
}

const notFound = () => new NotFoundException('Organization not found');
```

- **Guard berjalan setelah autentikasi.** Nest menjalankan global guard terlebih dahulu, sehingga pada saat `@UseGuards()` milik controller berjalan, `@nestjs/authentication` sudah memverifikasi token dan menetapkan `request.user`.
- **Id divalidasi di dalam guard.** Guard berjalan sebelum pipe, sehingga opsi `schema` pada `@Param()` belum memeriksa `orgId`. Tanpa pemeriksaan tersebut, `/orgs/not-a-uuid/projects` akan diteruskan ke PostgreSQL, yang akan menolak string tersebut untuk kolom `uuid`, sehingga klien menerima respons 500.
- **Pengguna yang bukan anggota mendapatkan 404**, respons yang sama seperti organisasi yang tidak ada, sebagaimana catatan pengguna lain pada tutorial JWT. Respons 403 justru mengonfirmasi bahwa id tersebut milik seseorang.
- **Anggota yang perannya terlalu rendah mendapatkan 403.** Mereka tahu organisasi tersebut ada; status tersebut memberi tahu mereka bahwa masalahnya terletak pada peran mereka, bukan pada proses masuk mereka.
- **`getAllAndOverride()` membaca `@MinRole()` milik method terlebih dahulu, baru milik class.** Sebuah controller dapat menetapkan nilai default untuk route-route-nya, dan sebuah route dapat menaikkannya. Tanpa keduanya, anggota mana pun dapat masuk.

Setiap controller di bawah ini menerapkan guard tersebut dengan `@UseGuards(OrganizationGuard)`. Nest membuat instance-nya di dalam module controller tersebut dan menginjeksi dependensinya di sana, sehingga tidak memerlukan entri provider.

> info **Petunjuk** Mengapa menggunakan guard, dan bukan policy dari [`@nestjs/authorization`](/security/authorization)? Global guard milik package tersebut berjalan sebelum guard milik controller, sehingga pemeriksaan `@Can()` tidak dapat menggunakan keanggotaan yang dimuat oleh guard ini, dan akan menolak dengan 403 di tempat yang seharusnya memberikan 404 untuk non-anggota. Saat izin berkembang melampaui hierarki peran, panggil policy dari service Anda dengan keanggotaan sebagai argumen, seperti yang dilakukan [Memeriksa pesanan satu per satu](/security/authorization#memeriksa-pesanan-per-record) terhadap sebuah pesanan.

#### Membuat organisasi

Perubahan mengenai siapa yang menjadi anggota suatu organisasi, dan sebagai apa, dicatat ke dalam log auditnya, begitu pula proyek yang dihapus. Setiap entri ditulis oleh transaksi perubahan itu sendiri: jika perubahan di-rollback, entrinya juga ikut di-rollback, dan setiap perubahan yang berhasil di-commit memiliki satu entri. Sebuah helper membuat aturan ini terlihat pada setiap pemanggilan:

```typescript
@@filename(src/audit/audit)
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { auditEvents } from '../database/schema.js';

export type AuditEntry = Pick<typeof auditEvents.$inferInsert, 'orgId' | 'actorId' | 'action' | 'data'>;

/** Records a change. Pass the change's transaction: the entry commits, or rolls back, with it. */
export async function audit(tx: Pick<NodePgDatabase, 'insert'>, entry: AuditEntry): Promise<void> {
  await tx.insert(auditEvents).values(entry);
}
```

Membuat organisasi memerlukan sebuah nama, dan mengubah peran anggota memerlukan peran baru:

```typescript
@@filename(src/organizations/organizations.schemas)
import { z } from 'zod';

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type CreateOrganizationDto = z.infer<typeof createOrganizationSchema>;

export const changeRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'member']),
});
export type ChangeRoleDto = z.infer<typeof changeRoleSchema>;
```

Service ini membuat organisasi, menampilkan daftar organisasi milik pengguna yang sedang masuk, dan membaca log audit suatu organisasi:

```typescript
@@filename(src/organizations/organizations.service)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { audit } from '../audit/audit.js';
import { auditEvents, memberships, organizations } from '../database/schema.js';

const columns = {
  id: organizations.id,
  name: organizations.name,
  createdAt: organizations.createdAt,
  role: memberships.role,
};

@Injectable()
export class OrganizationsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Creates an organization, with its creator as the first owner. */
  create(userId: string, name: string) {
    return this.db.transaction(async (tx) => {
      const [organization] = await tx.insert(organizations).values({ name }).returning();
      await tx.insert(memberships).values({ orgId: organization.id, userId, role: 'owner' });
      await audit(tx, { orgId: organization.id, actorId: userId, action: 'organization.created', data: { name } });
      return { ...organization, role: 'owner' as const };
    });
  }

  /** The organizations the user belongs to, with their role in each. */
  findMine(userId: string) {
    return this.db
      .select(columns)
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.orgId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(organizations.name));
  }

  auditLog(orgId: string) {
    return this.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.orgId, orgId))
      .orderBy(desc(auditEvents.createdAt))
      .limit(100);
  }
}
```

- **Membuat organisasi adalah satu transaksi**: organisasi, pemilik pertamanya, dan entri audit. Organisasi tanpa pemilik tidak akan tertinggal jika terjadi kegagalan di tengah jalan.
- **`GET /orgs` dimulai dari keanggotaan pengguna**, sehingga menampilkan daftar organisasi tempat mereka bergabung, dan tidak ada yang lain, tanpa guard.

```typescript
@@filename(src/organizations/organizations.controller)
import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentMembership, MinRole, type Membership } from './membership.js';
import { OrganizationGuard } from './organization.guard.js';
import { createOrganizationSchema, type CreateOrganizationDto } from './organizations.schemas.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('orgs')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createOrganizationSchema }) dto: CreateOrganizationDto) {
    return this.organizationsService.create(userId, dto.name);
  }

  @Get()
  findMine(@CurrentUser('id') userId: string) {
    return this.organizationsService.findMine(userId);
  }

  @UseGuards(OrganizationGuard)
  @MinRole('admin')
  @Get(':orgId/audit-events')
  auditLog(@CurrentMembership() { orgId }: Membership) {
    return this.organizationsService.auditLog(orgId);
  }
}
```

`POST /orgs` dan `GET /orgs` tidak memiliki `:orgId`, sehingga tidak menggunakan guard: setiap pengguna yang telah masuk dapat membuat organisasi. Route log audit memilikinya, dan hanya untuk admin dan pemilik.

#### Batasi setiap query ke organisasi

Proyek adalah milik suatu organisasi. Proyek baru memerlukan nama dan deskripsi opsional:

```typescript
@@filename(src/projects/projects.schemas)
import { z } from 'zod';

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5_000).default(''),
});
export type CreateProjectDto = z.infer<typeof createProjectSchema>;
```

Setiap query dalam service menerima id organisasi, dan menempatkannya di klausa `WHERE` di samping id proyek:

```typescript
@@filename(src/projects/projects.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { audit } from '../audit/audit.js';
import { projects, type Project } from '../database/schema.js';
import type { Membership } from '../organizations/membership.js';
import type { CreateProjectDto } from './projects.schemas.js';

@Injectable()
export class ProjectsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll(orgId: string): Promise<Project[]> {
    return this.db
      .select()
      .from(projects)
      .where(eq(projects.orgId, orgId))
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(100);
  }

  async findOne(orgId: string, id: string): Promise<Project> {
    const [project] = await this.db.select().from(projects).where(this.inOrg(orgId, id));
    return project ?? notFound();
  }

  async create(orgId: string, dto: CreateProjectDto): Promise<Project> {
    const [project] = await this.db
      .insert(projects)
      .values({ ...dto, orgId })
      .returning();
    return project;
  }

  remove({ orgId, userId }: Membership, id: string): Promise<void> {
    return this.db.transaction(async (tx) => {
      const [project] = await tx.delete(projects).where(this.inOrg(orgId, id)).returning();
      if (!project) {
        notFound();
      }
      await audit(tx, {
        orgId,
        actorId: userId,
        action: 'project.deleted',
        data: { projectId: id, name: project.name },
      });
    });
  }

  /** The project, if it belongs to the organization: another tenant's project is as missing as one that doesn't exist. */
  private inOrg(orgId: string, id: string) {
    return and(eq(projects.id, id), eq(projects.orgId, orgId));
  }
}

function notFound(): never {
  throw new NotFoundException('Project not found');
}
```

Controller mengambil id organisasi dari keanggotaan yang dimuat oleh guard:

```typescript
@@filename(src/projects/projects.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentMembership, MinRole, type Membership } from '../organizations/membership.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { createProjectSchema, type CreateProjectDto } from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

const projectId = { schema: z.uuid() };

// Every member reads and creates projects; only admins and owners delete them.
@UseGuards(OrganizationGuard)
@Controller('orgs/:orgId/projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  findAll(@CurrentMembership() { orgId }: Membership) {
    return this.projectsService.findAll(orgId);
  }

  @Get(':projectId')
  findOne(@CurrentMembership() { orgId }: Membership, @Param('projectId', projectId) id: string) {
    return this.projectsService.findOne(orgId, id);
  }

  @Post()
  create(@CurrentMembership() { orgId }: Membership, @Body({ schema: createProjectSchema }) dto: CreateProjectDto) {
    return this.projectsService.create(orgId, dto);
  }

  @MinRole('admin')
  @Delete(':projectId')
  @HttpCode(204)
  remove(@CurrentMembership() membership: Membership, @Param('projectId', projectId) id: string) {
    return this.projectsService.remove(membership, id);
  }
}
```

Daftarkan controller dan service tersebut di dalam module proyek:

```typescript
@@filename(src/projects/projects.module)
import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  controllers: [ProjectsController],
  providers: [ProjectsService],
})
export class ProjectsModule {}
```

Kedua pemeriksaan ini melindungi hal yang berbeda, dan masing-masing saling membutuhkan:

- **Guard** memeriksa apakah pengguna merupakan anggota organisasi di dalam URL.
- **Klausa `WHERE`** memeriksa apakah proyek tersebut milik organisasi itu. Tanpanya, anggota Acme dapat membaca proyek Globex melalui `/orgs/<Acme's id>/projects/<Globex's project id>`: guard akan membiarkan mereka masuk karena mereka tergabung di Acme, dan query akan menemukan proyek tersebut hanya berdasarkan id-nya.

Id organisasi berasal dari keanggotaan yang dimuat oleh guard, bukan dari URL, sehingga handler tidak dapat menggunakan id yang tidak diperiksa oleh guard. Bagian berikutnya akan memindahkan id tersebut ke dalam service itu sendiri. Proyek milik tenant lain akan menghasilkan 404, sama seperti proyek yang tidak ada. Menghapus proyek memerlukan hak admin, dan menulis entri audit dalam transaksi yang sama dengan `DELETE`.

#### Berikan setiap organisasi sub-tree DI sendiri

`ProjectsService` adalah sebuah singleton, dan setiap method-nya menerima id organisasi. Nest juga dapat membangun sebuah provider untuk satu organisasi, dengan id yang ditetapkan saat dibuat: sebuah [durable provider](/fundamentals/injection-scopes#durable-providers). Provider dengan cakupan request dibangun ulang untuk setiap request. Provider durable dibangun satu kali per grup request, dalam hal ini satu kali per organisasi, dan digunakan kembali untuk request grup berikutnya. Sebuah **strategi context id** memberi tahu Nest grup mana yang dimiliki oleh sebuah request:

```typescript
@@filename(src/tenancy/organization-context-id.strategy)
import { ContextIdFactory, type ContextId, type ContextIdResolver, type ContextIdStrategy } from '@nestjs/core';
import { z } from 'zod';

/** What durable providers get as `REQUEST`: only what the strategy puts here. */
export interface OrganizationPayload {
  orgId: string | null;
}

const uuid = z.uuid();

/** One DI sub-tree per organization, for the requests of `/orgs/:orgId/...`. */
export class OrganizationContextIdStrategy implements ContextIdStrategy {
  // Least recently used first.
  private readonly trees = new Map<string, { contextId: ContextId; payload: OrganizationPayload }>();

  constructor(private readonly maxTrees = 1_000) {}

  attach(contextId: ContextId, request: { params?: { orgId?: string } }): ContextIdResolver {
    // Runs before every guard, authentication included: this is still the client's input.
    const orgId = request.params?.orgId?.toLowerCase();
    if (!orgId || !uuid.safeParse(orgId).success) {
      // No organization: this request's own sub-tree, durable providers included.
      return { resolve: () => contextId, payload: { orgId: null } };
    }
    let tree = this.trees.get(orgId);
    if (tree) {
      this.trees.delete(orgId); // set again below, as the most recently used
    } else {
      tree = { contextId: ContextIdFactory.create(), payload: { orgId } };
    }
    this.trees.set(orgId, tree);
    if (this.trees.size > this.maxTrees) {
      // Forget the least recently used organization: its instances can be garbage-collected.
      this.trees.delete(this.trees.keys().next().value!);
    }
    const durable = tree.contextId;
    return { resolve: (info) => (info.isTreeDurable ? durable : contextId), payload: tree.payload };
  }
}
```

- **`attach()` membaca `request.params.orgId`.** Pada Node adapter, parameter route sudah ditetapkan saat dijalankan: mencatat `request.params` dari `attach()` menampilkan `orgId` dari setiap request `/orgs/:orgId/projects`.
- **Ini berjalan sebelum setiap guard, termasuk autentikasi**, sehingga id tersebut masih berupa input dari klien. Hanya UUID yang mendapatkan tree-nya sendiri. Selain itu akan mendapatkan context id milik request tersebut sendiri, sehingga tidak ada sesuatu yang durable yang dibagikan atau disimpan untuknya.
- **Jumlah tree dibatasi.** Contoh pada bab tersebut menyimpan sebuah `Map` yang terus bertambah pada setiap id baru, dan siapa pun, baik yang sudah masuk maupun belum, dapat mengirim UUID buatan. Setelah melewati `maxTrees`, strategi tersebut melupakan organisasi yang paling lama tidak digunakan. Nest menyimpan instance milik provider di dalam sebuah `WeakMap` dengan kunci objek context id (`InstanceWrapper` di `@nestjs/core`), sehingga instance organisasi yang terlupakan dapat di-garbage-collect setelah request terakhirnya selesai. Pada pengujian dengan `--expose-gc` dan batas dua, instance organisasi yang dikeluarkan berhasil dikumpulkan oleh garbage collector, dan request berikutnya membangun instance baru.
- **Payload adalah apa yang diterima oleh durable provider sebagai `REQUEST`**, dan hanya menyimpan apa yang diletakkan oleh strategi di sana: id organisasi. Pengguna yang sedang masuk tidak ada di dalamnya, begitu pula hal lain dari request.
- **Hanya request yang mencapai controller dengan cakupan request yang memanggil `attach()`.** Route di bawah `/auth`, `/me`, dan `/orgs` (tanpa id) dilayani oleh singleton, dan tidak pernah memanggilnya.

Daftarkan strategi tersebut satu kali, sebelum request pertama. `AppModule` melakukannya di dalam `onModuleInit()`, sehingga pengujian end-to-end, yang tidak menjalankan `main.ts`, juga mendapatkannya:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe, type OnModuleInit } from '@nestjs/common';
import { APP_GUARD, APP_PIPE, ContextIdFactory } from '@nestjs/core';
import { OrganizationContextIdStrategy } from './tenancy/organization-context-id.strategy.js';
// ...

@Module({
  // ...
})
export class AppModule implements OnModuleInit {
  onModuleInit() {
    // Before the first request: one DI sub-tree per organization, for durable providers.
    ContextIdFactory.apply(new OrganizationContextIdStrategy());
  }
}
```

`ProjectsService` menjadi durable. Service ini menginjeksi `REQUEST`, mengambil id organisasi darinya di dalam constructor, dan menambahkannya sendiri ke setiap query:

```typescript
@@filename(src/projects/projects.service)
import { Inject, Injectable, Logger, NotFoundException, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { audit } from '../audit/audit.js';
import { projects, type Project } from '../database/schema.js';
import type { OrganizationPayload } from '../tenancy/organization-context-id.strategy.js';
import type { CreateProjectDto } from './projects.schemas.js';

/** One instance per organization, built with its id: no caller can pass another one. */
@Injectable({ scope: Scope.REQUEST, durable: true })
export class ProjectsService {
  private readonly orgId: string;

  constructor(
    // The strategy's payload, not the HTTP request: this instance serves every request of the organization.
    @Inject(REQUEST) { orgId }: OrganizationPayload,
    @InjectDrizzle() private readonly db: NodePgDatabase,
  ) {
    // Not a valid organization id: built for this request alone, which the guard would refuse anyway.
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    this.orgId = orgId;
    new Logger(ProjectsService.name).log(`Created for organization ${orgId}`);
  }

  findAll(): Promise<Project[]> {
    return this.db
      .select()
      .from(projects)
      .where(eq(projects.orgId, this.orgId))
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(100);
  }

  async findOne(id: string): Promise<Project> {
    const [project] = await this.db.select().from(projects).where(this.inOrg(id));
    return project ?? notFound();
  }

  async create(dto: CreateProjectDto): Promise<Project> {
    const [project] = await this.db
      .insert(projects)
      .values({ ...dto, orgId: this.orgId })
      .returning();
    return project;
  }

  remove(actorId: string, id: string): Promise<void> {
    return this.db.transaction(async (tx) => {
      const [project] = await tx.delete(projects).where(this.inOrg(id)).returning();
      if (!project) {
        notFound();
      }
      await audit(tx, {
        orgId: this.orgId,
        actorId,
        action: 'project.deleted',
        data: { projectId: id, name: project.name },
      });
    });
  }

  private inOrg(id: string) {
    return and(eq(projects.id, id), eq(projects.orgId, this.orgId));
  }
}

function notFound(): never {
  throw new NotFoundException('Project not found');
}
```

Method-methodnya tidak lagi menerima id tersebut, sehingga controller berhenti meneruskannya:

```typescript
@@filename(src/projects/projects.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import { MinRole } from '../organizations/membership.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { createProjectSchema, type CreateProjectDto } from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

const projectId = { schema: z.uuid() };

// Durable too, through ProjectsService: one instance per organization.
// Every member reads and creates projects; only admins and owners delete them.
@UseGuards(OrganizationGuard)
@Controller('orgs/:orgId/projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  findAll() {
    return this.projectsService.findAll();
  }

  @Get(':projectId')
  findOne(@Param('projectId', projectId) id: string) {
    return this.projectsService.findOne(id);
  }

  @Post()
  create(@Body({ schema: createProjectSchema }) dto: CreateProjectDto) {
    return this.projectsService.create(dto);
  }

  @MinRole('admin')
  @Delete(':projectId')
  @HttpCode(204)
  remove(@CurrentUser('id') userId: string, @Param('projectId', projectId) id: string) {
    return this.projectsService.remove(userId, id);
  }
}
```

Mulai ulang aplikasi, lalu tampilkan daftar proyek dari dua organisasi sebanyak enam kali secara bergantian, sebagai anggota dari keduanya. Variabel `BOB`, `ACME`, dan `GLOBEX` diatur seperti pada [Coba sekarang](/tutorials/multi-tenant-saas#coba-jalankan):

```bash
$ for org in $ACME $ACME $GLOBEX $ACME $GLOBEX $GLOBEX; do curl -s -o /dev/null -w '%{http_code} ' localhost:3000/orgs/$org/projects -H "$BOB"; done
200 200 200 200 200 200
```

Log aplikasi memiliki satu baris per organisasi, dari constructor masing-masing service pada request pertama organisasi tersebut:

```bash
LOG [ProjectsService] Created for organization dcf74914-8aff-4ea0-938f-8054466e6e4b
LOG [ProjectsService] Created for organization a679e0ce-fb7c-449e-89d9-644c25f82783
```

- **Sifat durable merambat ke atas.** `ProjectsController` bergantung pada durable provider dan tidak ada hal lain yang ber-scope request, sehingga controller ini juga menjadi durable: satu instance per organisasi, dibangun bersama service pada request pertama organisasi tersebut, seperti yang dijelaskan dalam petunjuk di [Durable provider](/fundamentals/injection-scopes#durable-providers). Controller dan service lainnya tetap berupa singleton. Provider yang meng-inject provider ber-scope request yang tidak durable akan membuat segala sesuatu yang bergantung padanya menjadi ber-scope request, dibangun ulang untuk setiap request.
- **Biayanya.** Setiap request ke route proyek kini menjalankan `attach()` dan pencarian pada `Map`, dan request pertama setiap organisasi membangun controller dan service-nya. Service ber-scope request akan membangun keduanya untuk setiap request (lihat [Performa](/fundamentals/injection-scopes#performance)). Tutorial ini tidak mengukur perbedaannya.
- **Constructor berjalan sebelum guard.** Nest membangun controller ber-scope request dan dependensinya sebelum menjalankan guard apa pun. Untuk id yang bukan UUID, constructor melempar 404 yang seharusnya dijawab oleh guard. Untuk id yang formatnya valid dari organisasi yang tidak ada, atau request tanpa token, tree tetap dibangun, lalu guard menolak request tersebut. Batas maksimal membatasi berapa banyak tree semacam itu yang dapat ada.
- **Tree adalah cache, bukan batas otorisasi.** `OrganizationGuard` tetap memutuskan apakah pemanggil boleh menggunakan organisasi tersebut, dari parameter route yang sama dengan yang dibaca oleh strategi. Keduanya harus membaca parameter yang sama: dengan strategi yang menempatkan setiap organisasi dalam satu tree, pengujian tenant di akhir tutorial ini gagal karena Bob dapat membaca proyek Acme melalui URL Globex, yang diizinkan oleh keanggotaannya di Globex.
- **Tidak ada data milik pengguna atau request yang boleh masuk ke dalam durable provider.** Setiap request dari organisasi berbagi instance yang sama, sehingga field yang ditetapkan oleh satu request akan dibaca oleh request berikutnya, siapa pun yang mengirimkannya. Terimalah pengguna sebagai argumen, seperti `remove()` yang mengambil id aktor dari `@CurrentUser()`, yang membaca request yang sedang ditangani bahkan di dalam durable controller. Di dalam provider ber-scope request yang tidak durable, `REQUEST` adalah HTTP request itu sendiri dengan field dari payload yang ditetapkan kepadanya, tetapi constructor-nya juga berjalan sebelum guard: `request.user` masih kosong di sana, dan baru diisi saat handler memanggil suatu method.

Dengan satu database, meneruskan id seperti pada bagian sebelumnya menjaga query tetap terbatas cakupannya dan setiap provider tetap menjadi singleton. Durable tree memberikan keuntungan ketika setiap organisasi membutuhkan objek tersendiri yang layak dibangun satu kali, seperti connection pool ke database organisasi itu sendiri yang dibuat di dalam constructor yang sama.

#### Jangan pernah kehilangan owner terakhir

Owner dan admin mengelola para anggota. Aturannya:

- Admin mengubah peran anggota dan admin, serta menghapus mereka. Hanya owner yang dapat menjadikan owner, dan hanya owner yang dapat mengubah atau menghapus seorang owner.
- Sebuah organisasi selalu memiliki setidaknya satu owner.

Aturan kedua adalah bagian yang sulit. Pendekatan yang paling jelas adalah menghitung jumlah owner, lalu menurunkan jabatan hanya jika jumlahnya dua atau lebih. Dua owner yang mengundurkan diri pada saat yang bersamaan akan sama-sama menghitung dua owner, kedua penurunan jabatan tetap dilanjutkan, dan organisasi pun tidak lagi memiliki owner. `UPDATE` bersyarat dengan perhitungan di dalam klausa `WHERE` juga tidak membantu: kedua pernyataan memperbarui baris yang berbeda sehingga tidak ada yang saling menunggu, dan perhitungan masing-masing tetap melihat dua owner. Sebuah [pengujian](/tutorials/multi-tenant-saas#uji-aplikasi) di akhir tutorial ini menjalankan sepuluh race condition semacam itu: tanpa lock di bawah ini, sembilan atau sepuluh dari sepuluh organisasi berakhir tanpa owner pada setiap pengujian.

Solusinya adalah mengambil row lock organisasi sebelum menyentuh keanggotaannya. Perubahan pada keanggotaan satu organisasi kemudian berjalan satu per satu, dan setiap perubahan melihat apa yang telah di-commit oleh perubahan sebelumnya:

```typescript
@@filename(src/organizations/members.service)
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, exists, ne, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { alias } from 'drizzle-orm/pg-core';
import { audit } from '../audit/audit.js';
import { memberships, organizations, users } from '../database/schema.js';
import type { Membership, Role } from './membership.js';

const others = alias(memberships, 'others');

@Injectable()
export class MembersService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll(orgId: string) {
    return this.db
      .select({ userId: users.id, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.orgId, orgId))
      .orderBy(asc(users.email));
  }

  changeRole(actor: Membership, userId: string, role: Role) {
    return this.db.transaction(async (tx) => {
      const manager = await this.lock(tx, actor);
      if (role === 'owner' && manager.role !== 'owner') {
        throw new ForbiddenException('Only owners can make owners');
      }
      const [member] = await tx
        .update(memberships)
        .set({ role })
        .where(
          and(
            this.manageable(manager, userId),
            // Demoting an owner needs another owner to stay.
            role === 'owner' ? undefined : this.leavesAnOwner(tx),
          ),
        )
        .returning();
      if (!member) {
        return this.refuse(tx, manager, userId);
      }
      await audit(tx, {
        orgId: actor.orgId,
        actorId: actor.userId,
        action: 'member.role_changed',
        data: { userId, role },
      });
      return member;
    });
  }

  remove(actor: Membership, userId: string) {
    return this.db.transaction(async (tx) => {
      const manager = await this.lock(tx, actor);
      const [member] = await tx
        .delete(memberships)
        .where(and(this.manageable(manager, userId), this.leavesAnOwner(tx)))
        .returning();
      if (!member) {
        return this.refuse(tx, manager, userId);
      }
      await audit(tx, { orgId: actor.orgId, actorId: actor.userId, action: 'member.removed', data: { userId } });
    });
  }

  /**
   * Locks the organization's row until the transaction ends, so changes to its
   * memberships run one at a time, each seeing the one before it. Returns the
   * actor's membership as it is now: the guard read it before the lock.
   */
  private async lock(tx: Pick<NodePgDatabase, 'select'>, actor: Membership): Promise<Membership> {
    await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, actor.orgId))
      .for('update');
    // A statement of its own, so it sees what committed while it waited for the lock.
    const [current] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.orgId, actor.orgId), eq(memberships.userId, actor.userId)));
    if (!current) {
      throw new NotFoundException('Organization not found');
    }
    if (current.role === 'member') {
      throw new ForbiddenException('Requires the admin role');
    }
    return { ...actor, role: current.role };
  }

  /** The member's row, if the actor may change it: admins change admins and members, owners anyone. */
  private manageable(actor: Membership, userId: string) {
    return and(
      eq(memberships.orgId, actor.orgId),
      eq(memberships.userId, userId),
      actor.role === 'owner' ? undefined : ne(memberships.role, 'owner'),
    );
  }

  /** True unless the row is the organization's last owner. */
  private leavesAnOwner(tx: Pick<NodePgDatabase, 'select'>) {
    return or(
      ne(memberships.role, 'owner'),
      exists(
        tx
          .select({ one: sql`1` })
          .from(others)
          .where(
            and(eq(others.orgId, memberships.orgId), eq(others.role, 'owner'), ne(others.userId, memberships.userId)),
          ),
      ),
    );
  }

  /** Why a change matched no row: 404, 403 or 409. */
  private async refuse(tx: Pick<NodePgDatabase, 'select'>, actor: Membership, userId: string): Promise<never> {
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.orgId, actor.orgId), eq(memberships.userId, userId)));
    if (!member) {
      throw new NotFoundException('Member not found');
    }
    if (member.role === 'owner' && actor.role !== 'owner') {
      throw new ForbiddenException('Only owners can change owners');
    }
    throw new ConflictException('An organization needs at least one owner');
  }
}
```

- **`lock()` berjalan paling pertama pada setiap perubahan keanggotaan.** `SELECT ... FOR UPDATE` pada baris organisasi membuat perubahan kedua pada organisasi yang sama menunggu hingga perubahan pertama di-commit. Hanya perubahan keanggotaan yang mengambil lock tersebut, dan hanya untuk organisasinya sendiri: pembacaan, penulisan proyek, dan organisasi lain tidak perlu menunggu.
- **Peran aktor dibaca ulang di bawah lock.** Guard membacanya saat request dimulai, dan perubahan lain mungkin telah menurunkan jabatan atau menghapus aktor sejak saat itu. Jika hanya mengandalkan salinan dari guard, pada organisasi dengan tiga owner, Ada dapat menghapus Bob sementara Bob menurunkan jabatan Ada, dan keduanya akan berhasil, meskipun kedua urutan eksekusi tersebut tidak mengizinkannya. Di bawah isolation level default PostgreSQL, setiap pernyataan melihat data yang telah di-commit sebelum pernyataan itu dimulai, sehingga pembacaan setelah lock akan melihat perubahan yang sebelumnya menahan lock tersebut. Aktor yang bukan lagi admin atau owner akan mendapatkan 403, dan yang bukan lagi anggota akan mendapatkan 404.
- **Aturan mengenai target berada di dalam klausa `WHERE` pernyataan**: peran saat ini, dan apakah masih ada owner lain yang tersisa. `UPDATE` juga dimulai setelah lock diberikan, sehingga ketika dua owner mengundurkan diri bersamaan, subquery yang kedua akan melihat penurunan jabatan yang pertama, dan penurunan jabatan kedua tidak mengubah baris mana pun.
- **Tidak ada baris yang berubah: `refuse()` menjelaskan alasannya**, dengan membaca di bawah lock yang sama: 404 ketika pengguna bukan anggota, 403 ketika admin menyentuh owner, dan 409 ketika perubahan tersebut akan membuat organisasi tidak memiliki owner.
- **Entri audit ditulis hanya ketika sebuah baris berubah**, oleh transaksi yang sama. Perubahan yang ditolak tidak mencatat apa pun, dan jika penulisan entri gagal, perubahan tersebut ikut di-rollback.

```typescript
@@filename(src/organizations/members.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentMembership, MinRole, type Membership } from './membership.js';
import { MembersService } from './members.service.js';
import { OrganizationGuard } from './organization.guard.js';
import { changeRoleSchema, type ChangeRoleDto } from './organizations.schemas.js';

const userId = { schema: z.uuid() };

@UseGuards(OrganizationGuard)
@Controller('orgs/:orgId/members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  findAll(@CurrentMembership() { orgId }: Membership) {
    return this.membersService.findAll(orgId);
  }

  @MinRole('admin')
  @Patch(':userId')
  changeRole(
    @CurrentMembership() actor: Membership,
    @Param('userId', userId) id: string,
    @Body({ schema: changeRoleSchema }) { role }: ChangeRoleDto,
  ) {
    return this.membersService.changeRole(actor, id, role);
  }

  @MinRole('admin')
  @Delete(':userId')
  @HttpCode(204)
  remove(@CurrentMembership() actor: Membership, @Param('userId', userId) id: string) {
    return this.membersService.remove(actor, id);
  }
}
```

Daftarkan kedua controller dan kedua service di dalam module organizations:

```typescript
@@filename(src/organizations/organizations.module)
import { Module } from '@nestjs/common';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

@Module({
  controllers: [OrganizationsController, MembersController],
  providers: [OrganizationsService, MembersService],
})
export class OrganizationsModule {}
```

#### Undang anggota melalui email

Seorang admin mengundang seseorang melalui alamat email mereka. Email undangan berisi tautan dengan sebuah token, dan membukanya akan menambahkan pengguna yang sedang masuk ke organisasi tersebut. [`@nestjs/mail`](/application/mail) mengirimkannya. Root module mendaftarkan `MailModule` dengan `LogMailTransport`, yang mencatat setiap email, termasuk tautannya, alih-alih mengirimkannya. Di lingkungan produksi, beralihlah ke SMTP atau API email, seperti yang ditunjukkan di [Kirim di produksi](/application/mail#mengirim-di-lingkungan-produksi); module akan memberikan peringatan saat startup ketika `NODE_ENV` bernilai `production` dan transport yang digunakan adalah transport untuk pengembangan.

Sebuah mail class merender undangan tersebut. Isinya cukup kecil untuk ditulis langsung dengan tagged template `html`, yang melakukan escape pada setiap nilai yang disisipkan, sehingga organisasi bernama `<b>Acme</b>` akan tampil sebagai teks, bukan markup:

```typescript
@@filename(src/invitations/invitation.mail)
import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';

export interface InvitationMailData {
  organization: string;
  invitedBy: string;
  url: string;
}

@Injectable()
export class InvitationMail implements Mailable<InvitationMailData> {
  render({ organization, invitedBy, url }: InvitationMailData) {
    return {
      subject: `Join ${organization}`,
      // `html` escapes every value: an organization named <script> stays text.
      html: html`
        <p>${invitedBy} invited you to join ${organization}.</p>
        <p><a href="${url}">Accept the invitation</a></p>
        <p>The link works once, within 7 days.</p>
      `,
    };
  }
}
```

Sebuah undangan mencantumkan alamat email dan peran, dan menerimanya akan mengambil token dari tautan:

```typescript
@@filename(src/invitations/invitations.schemas)
import { z } from 'zod';

export const createInvitationSchema = z.object({
  // Stored as users.email is, so the accepting user's address matches it.
  email: z.email().transform((email) => email.normalize('NFC').toLowerCase()),
  // Owners are made, not invited: see PATCH /orgs/:orgId/members/:userId.
  role: z.enum(['admin', 'member']).default('member'),
});
export type CreateInvitationDto = z.infer<typeof createInvitationSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(1).max(100),
});
export type AcceptInvitationDto = z.infer<typeof acceptInvitationSchema>;
```

Service akan membuat undangan serta mengirimkan email, dan menghabiskan token ketika seseorang menerimanya:

```typescript
@@filename(src/invitations/invitations.service)
import { createHash, randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Mailer } from '@nestjs/mail';
import { and, eq, gt } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { audit } from '../audit/audit.js';
import type { Env } from '../config.js';
import { invitations, memberships, organizations } from '../database/schema.js';
import type { Membership } from '../organizations/membership.js';
import type { User } from '../users/user.js';
import { InvitationMail } from './invitation.mail.js';
import type { CreateInvitationDto } from './invitations.schemas.js';

const TTL_MS = 7 * 24 * 60 * 60 * 1000;

const columns = {
  id: invitations.id,
  email: invitations.email,
  role: invitations.role,
  expiresAt: invitations.expiresAt,
  createdAt: invitations.createdAt,
};

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class InvitationsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly mailer: Mailer,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async invite(actor: Membership, inviter: User, { email, role }: CreateInvitationDto) {
    const token = randomBytes(32).toString('base64url');
    const values = { role, tokenHash: hash(token), invitedBy: actor.userId, expiresAt: new Date(Date.now() + TTL_MS) };

    const { invitation, organization } = await this.db.transaction(async (tx) => {
      // Inviting the same address again replaces the token: the earlier link stops working.
      const [invitation] = await tx
        .insert(invitations)
        .values({ ...values, orgId: actor.orgId, email })
        .onConflictDoUpdate({
          target: [invitations.orgId, invitations.email],
          set: { ...values, createdAt: new Date() },
        })
        .returning(columns);
      const [organization] = await tx
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, actor.orgId));
      await audit(tx, { orgId: actor.orgId, actorId: actor.userId, action: 'invitation.sent', data: { email, role } });
      return { invitation, organization };
    });

    // After the commit, never inside the transaction: it would hold its connection
    // and locks for as long as the mail server takes to answer.
    const url = new URL('/invitations/accept', this.config.get('APP_URL', { infer: true }));
    url.searchParams.set('token', token);
    await this.mailer.send(InvitationMail, {
      to: email,
      data: { organization: organization.name, invitedBy: inviter.email, url: url.href },
    });
    return invitation;
  }

  /** Spends the token: the signed-in user joins the organization it was sent for. */
  accept(user: User, token: string) {
    return this.db.transaction(async (tx) => {
      // Taking the invitation is the first statement: of two requests with the same
      // token, one deletes the row and the other finds nothing.
      const [invitation] = await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.tokenHash, hash(token)),
            // Only for the address it was sent to, so a forwarded link is useless.
            eq(invitations.email, user.email),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .returning();
      if (!invitation) {
        throw new NotFoundException('Invitation not found or expired');
      }
      // Already a member: keep the role they have.
      const [joined] = await tx
        .insert(memberships)
        .values({ orgId: invitation.orgId, userId: user.id, role: invitation.role })
        .onConflictDoNothing()
        .returning();
      if (joined) {
        await audit(tx, {
          orgId: invitation.orgId,
          actorId: user.id,
          action: 'member.joined',
          data: { invitationId: invitation.id, role: invitation.role },
        });
      }
      const [membership] = await tx
        .select({ orgId: memberships.orgId, userId: memberships.userId, role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.orgId, invitation.orgId), eq(memberships.userId, user.id)));
      return membership;
    });
  }
}
```

- **Token berupa 32 byte acak, dan hanya SHA-256-nya yang disimpan.** Token itu sendiri hanya ada di dalam email dan tidak di tempat lain.
- **Mengundang alamat yang sama lagi akan menggantikan undangan sebelumnya**, dengan upsert pada organisasi dan alamat tersebut. Tautan sebelumnya berhenti berfungsi karena hash-nya sudah tidak ada.
- **Email dikirim setelah transaksi di-commit.** Mengirim di dalam transaksi akan membuatnya tetap terbuka, menahan koneksi dan lock-nya selama mail server membutuhkan waktu untuk menjawab. Jika pengiriman gagal, klien mendapat error dan undangan tetap ada, sehingga mengundang ulang akan mengirimkan tautan baru. Bila sebuah email tidak boleh hilang, kirimkan melalui outbox, seperti yang ditunjukkan di [Kirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit).
- **Menerima undangan mengambilnya dengan `DELETE ... RETURNING` sebagai statement pertamanya.** Dua request dengan token yang sama tidak bisa sama-sama mendapatkan baris tersebut: request kedua menunggu transaksi request pertama selesai, lalu tidak menemukan apa pun. Token digunakan tepat satu kali, tanpa perlu menandainya sebagai sudah dipakai.
- **Undangan hanya berlaku untuk alamat yang dikirimi email tersebut.** `DELETE` juga mencocokkan email pengguna yang sedang masuk, sehingga tautan yang diteruskan tidak memungkinkan orang lain bergabung, dan tidak menghabiskan undangan tersebut. Undangan yang kedaluwarsa tidak cocok dengan baris apa pun.
- **Menerima undangan ketika Anda sudah menjadi anggota akan mempertahankan peran Anda.** `onConflictDoNothing()` membiarkan keanggotaan yang ada apa adanya, alih-alih mengubah seorang pemilik (owner) menjadi anggota (member).

Mengundang membutuhkan seorang admin. Menerima undangan dapat dilakukan oleh pengguna mana pun yang sedang masuk, sehingga route-nya berada di luar `/orgs/:orgId`:

```typescript
@@filename(src/invitations/invitations.controller)
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CurrentMembership, MinRole, type Membership } from '../organizations/membership.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import type { User } from '../users/user.js';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  type AcceptInvitationDto,
  type CreateInvitationDto,
} from './invitations.schemas.js';
import { InvitationsService } from './invitations.service.js';

@Controller()
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @UseGuards(OrganizationGuard)
  @MinRole('admin')
  @Post('orgs/:orgId/invitations')
  invite(
    @CurrentMembership() actor: Membership,
    @CurrentUser() user: User,
    @Body({ schema: createInvitationSchema }) dto: CreateInvitationDto,
  ) {
    return this.invitationsService.invite(actor, user, dto);
  }

  // No :orgId and no guard: the user isn't a member yet. The token says which organization.
  @Post('invitations/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: User, @Body({ schema: acceptInvitationSchema }) { token }: AcceptInvitationDto) {
    return this.invitationsService.accept(user, token);
  }
}
```

Daftarkan controller, service, dan mail class di dalam module invitations:

```typescript
@@filename(src/invitations/invitations.module)
import { Module } from '@nestjs/common';
import { InvitationMail } from './invitation.mail.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  controllers: [InvitationsController],
  providers: [InvitationsService, InvitationMail],
})
export class InvitationsModule {}
```

Body request dari `POST /orgs/:orgId/invitations` mencantumkan sebuah email, sehingga throttler `account` dari tutorial JWT menghitungnya per alamat yang diundang dan alamat IP: seorang admin dapat mengundang satu alamat sebanyak lima kali dalam 15 menit, yang juga merupakan batas wajar untuk seberapa banyak email yang diterima satu kotak masuk dari Anda.

#### Coba jalankan

Jalankan aplikasi:

```bash
$ npm run start
```

Daftarkan Ada, Bob, dan Carol, seperti pada tutorial JWT, dan simpan access token mereka (dipersingkat di sini dan selanjutnya):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ BOB="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ CAROL="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

Ada membuat Acme, dan Bob membuat Globex. Masing-masing menjadi pemilik organisasi yang mereka buat:

```bash
$ curl localhost:3000/orgs -H "$ADA" --json '{"name":"Acme"}'
{"id":"1a01c225-98f1-405b-8603-91b4598b2862","name":"Acme","createdAt":"2026-11-19T22:02:34.959Z","role":"owner"}
$ curl localhost:3000/orgs -H "$BOB" --json '{"name":"Globex"}'
{"id":"3bde374d-da6b-496b-8ddc-5accb192b6ec","name":"Globex","createdAt":"2026-11-19T22:02:34.999Z","role":"owner"}
$ ACME=1a01c225-98f1-405b-8603-91b4598b2862
$ GLOBEX=3bde374d-da6b-496b-8ddc-5accb192b6ec
```

Ada menambahkan sebuah proyek ke Acme. Bagi Bob, Acme tidak ada, dan dari route milik Globex, proyek milik Acme juga tidak ada:

```bash
$ curl localhost:3000/orgs/$ACME/projects -H "$ADA" --json '{"name":"Website redesign"}'
{"id":"49b827a9-2fca-403b-bb6e-d31a461fa796","orgId":"1a01c225-98f1-405b-8603-91b4598b2862","name":"Website redesign","description":"","createdAt":"2026-11-19T22:02:35.036Z","updatedAt":"2026-11-19T22:02:35.036Z"}
$ PROJECT=49b827a9-2fca-403b-bb6e-d31a461fa796
$ curl -i localhost:3000/orgs/$ACME/projects -H "$BOB"
HTTP/1.1 404 Not Found
{"message":"Organization not found","error":"Not Found","statusCode":404}
$ curl localhost:3000/orgs/$GLOBEX/projects/$PROJECT -H "$BOB"
{"message":"Project not found","error":"Not Found","statusCode":404}
$ curl localhost:3000/orgs/not-a-uuid/projects -H "$BOB"
{"message":"Organization not found","error":"Not Found","statusCode":404}
```

Ada mengundang Bob sebagai admin, dan Carol sebagai anggota. Response tidak berisi token; hanya email yang memuatnya:

```bash
$ curl localhost:3000/orgs/$ACME/invitations -H "$ADA" --json '{"email":"bob@example.com","role":"admin"}'
{"id":"7645d709-4b9d-4165-b0d3-f0ebfdd46451","email":"bob@example.com","role":"admin","expiresAt":"2026-11-26T22:02:35.113Z","createdAt":"2026-11-19T22:02:35.114Z"}
$ curl localhost:3000/orgs/$ACME/invitations -H "$ADA" --json '{"email":"carol@example.com"}'
{"id":"ccf6b16b-419d-43ca-b4c0-ddf073b89ffe","email":"carol@example.com","role":"member","expiresAt":"2026-11-26T22:02:35.138Z","createdAt":"2026-11-19T22:02:35.139Z"}
```

Log aplikasi menampilkan setiap email, dengan bagian teksnya pada level `debug`:

```bash
LOG [LogMailTransport] "Join Acme" to bob@example.com
DEBUG [LogMailTransport] ada@example.com invited you to join Acme.

Accept the invitation (http://localhost:5173/invitations/accept?token=CqkmdRyycidnm9PMyB9nxIDoepD3rn0E-b7YctKK6u4)

The link works once, within 7 days.
```

Carol tidak bisa menggunakan tautan milik Bob. Bob bisa, satu kali:

```bash
$ curl localhost:3000/invitations/accept -H "$CAROL" --json '{"token":"CqkmdRyycidnm9PMyB9nxIDoepD3rn0E-b7YctKK6u4"}'
{"message":"Invitation not found or expired","error":"Not Found","statusCode":404}
$ curl localhost:3000/invitations/accept -H "$BOB" --json '{"token":"CqkmdRyycidnm9PMyB9nxIDoepD3rn0E-b7YctKK6u4"}'
{"orgId":"1a01c225-98f1-405b-8603-91b4598b2862","userId":"da02b285-ec5c-419e-a6e4-9efaa8e3d87f","role":"admin"}
$ curl localhost:3000/invitations/accept -H "$BOB" --json '{"token":"CqkmdRyycidnm9PMyB9nxIDoepD3rn0E-b7YctKK6u4"}'
{"message":"Invitation not found or expired","error":"Not Found","statusCode":404}
$ curl localhost:3000/orgs -H "$BOB"
[{"id":"1a01c225-98f1-405b-8603-91b4598b2862","name":"Acme","createdAt":"2026-11-19T22:02:34.959Z","role":"admin"},{"id":"3bde374d-da6b-496b-8ddc-5accb192b6ec","name":"Globex","createdAt":"2026-11-19T22:02:34.999Z","role":"owner"}]
```

Carol menerima undangannya dengan cara yang sama. Sebagai anggota, ia bisa melihat daftar anggota, tetapi tidak bisa mengundang siapa pun:

```bash
$ curl localhost:3000/orgs/$ACME/members -H "$CAROL"
[{"userId":"e506ea03-5119-42d3-ad94-8c07e4a9f7c5","email":"ada@example.com","role":"owner","joinedAt":"2026-11-19T22:02:34.959Z"},{"userId":"da02b285-ec5c-419e-a6e4-9efaa8e3d87f","email":"bob@example.com","role":"admin","joinedAt":"2026-11-19T22:02:36.215Z"},{"userId":"b25e382d-62c2-47c5-8f58-3680c6af6dc1","email":"carol@example.com","role":"member","joinedAt":"2026-11-19T22:02:36.266Z"}]
$ curl localhost:3000/orgs/$ACME/invitations -H "$CAROL" --json '{"email":"dave@example.com"}'
{"message":"Requires the admin role","error":"Forbidden","statusCode":403}
$ ADA_ID=e506ea03-5119-42d3-ad94-8c07e4a9f7c5
$ BOB_ID=da02b285-ec5c-419e-a6e4-9efaa8e3d87f
$ CAROL_ID=b25e382d-62c2-47c5-8f58-3680c6af6dc1
```

Bob, seorang admin, tidak bisa menjadikan seseorang sebagai pemilik ataupun menyentuh seorang pemilik. Ada, satu-satunya pemilik, tidak bisa turun jabatan sampai ada pemilik lain:

```bash
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$CAROL_ID -H "$BOB" --json '{"role":"owner"}'
{"message":"Only owners can make owners","error":"Forbidden","statusCode":403}
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$ADA_ID -H "$BOB" --json '{"role":"member"}'
{"message":"Only owners can change owners","error":"Forbidden","statusCode":403}
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$ADA_ID -H "$ADA" --json '{"role":"admin"}'
{"message":"An organization needs at least one owner","error":"Conflict","statusCode":409}
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$BOB_ID -H "$ADA" --json '{"role":"owner"}'
{"orgId":"1a01c225-98f1-405b-8603-91b4598b2862","userId":"da02b285-ec5c-419e-a6e4-9efaa8e3d87f","role":"owner","createdAt":"2026-11-19T22:02:36.215Z"}
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$ADA_ID -H "$ADA" --json '{"role":"admin"}'
{"orgId":"1a01c225-98f1-405b-8603-91b4598b2862","userId":"e506ea03-5119-42d3-ad94-8c07e4a9f7c5","role":"admin","createdAt":"2026-11-19T22:02:34.959Z"}
$ curl -X PATCH localhost:3000/orgs/$ACME/members/$BOB_ID -H "$BOB" --json '{"role":"admin"}'
{"message":"An organization needs at least one owner","error":"Conflict","statusCode":409}
```

Bob, yang kini menjadi pemilik, menghapus Carol, dan Ada, seorang admin, menghapus proyek (keduanya menjawab `204 No Content`). Log audit mencatat setiap perubahan, yang terbaru di urutan paling atas, dan tidak ada catatan untuk request yang ditolak:

```bash
$ curl -X DELETE localhost:3000/orgs/$ACME/members/$CAROL_ID -H "$BOB"
$ curl -X DELETE localhost:3000/orgs/$ACME/projects/$PROJECT -H "$ADA"
$ curl -s localhost:3000/orgs/$ACME/audit-events -H "$BOB" | jq -c '.[] | {action, data}'
{"action":"project.deleted","data":{"name":"Website redesign","projectId":"49b827a9-2fca-403b-bb6e-d31a461fa796"}}
{"action":"member.removed","data":{"userId":"b25e382d-62c2-47c5-8f58-3680c6af6dc1"}}
{"action":"member.role_changed","data":{"role":"admin","userId":"e506ea03-5119-42d3-ad94-8c07e4a9f7c5"}}
{"action":"member.role_changed","data":{"role":"owner","userId":"da02b285-ec5c-419e-a6e4-9efaa8e3d87f"}}
{"action":"member.joined","data":{"role":"member","invitationId":"ccf6b16b-419d-43ca-b4c0-ddf073b89ffe"}}
{"action":"member.joined","data":{"role":"admin","invitationId":"7645d709-4b9d-4165-b0d3-f0ebfdd46451"}}
{"action":"invitation.sent","data":{"role":"member","email":"carol@example.com"}}
{"action":"invitation.sent","data":{"role":"admin","email":"bob@example.com"}}
{"action":"organization.created","data":{"name":"Acme"}}
```

Setiap entri juga memiliki `id`, `orgId`, `actorId` dari pihak yang melakukan perubahan, dan `createdAt`.

#### Uji aplikasi

Jaminan yang penting di sini berkaitan dengan tenant dan race condition: anggota dari satu organisasi tidak boleh mendapatkan apa pun dari organisasi lain, sebuah undangan hanya digunakan satu kali, dan dua pemilik tidak bisa sama-sama turun jabatan sehingga meninggalkan organisasi tanpa pemilik. Database in-process seperti PGlite hanya memiliki satu koneksi, tempat request tidak pernah benar-benar saling berpacu (race), sehingga pengujian ini dijalankan terhadap server PostgreSQL sungguhan melalui connection pool, dengan `app.inject()` yang mengirimkan request secara bersamaan. Transport email diganti dengan `InMemoryMailTransport`, yang menyimpan email yang diterimanya sehingga pengujian dapat mengikuti tautan di dalam undangan (lihat [Testing](/application/mail#pengujian) pada bab mail):

```typescript
@@filename(test/organizations.e2e-spec)
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { auditEvents, memberships } from '../src/database/schema.js';

// A real PostgreSQL with a pool, so concurrent requests really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('SaaS API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  const mailbox = new InMemoryMailTransport();
  let app: NestNodeApplication;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, organizations, refresh_tokens CASCADE`);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      // Keeps the mails, so the test can follow the invitation link.
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await app.init();
  });

  afterAll(() => app.close()); // closes the pool too

  let clients = 0;

  /** Signs a user up, and returns their id and a function that sends requests as them. */
  async function signUp(name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email: `${name}@example.com`, password: 'correct horse battery' },
      // Sign-up is rate-limited per IP address: each user gets one of their own.
      remoteAddress: `10.0.0.${++clients}`,
    });
    const headers = { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
    const me = await app.inject({ method: 'GET', url: '/me', headers });
    const send = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url, headers, payload });
    return { id: me.json<{ id: string }>().id, send };
  }

  async function createOrganization(owner: Awaited<ReturnType<typeof signUp>>, name: string) {
    const res = await owner.send('POST', '/orgs', { name });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  }

  it("keeps each organization's data to its members", async () => {
    const ada = await signUp('ada');
    const bob = await signUp('bob');
    const acme = await createOrganization(ada, 'Acme');
    const globex = await createOrganization(bob, 'Globex');
    const project = (await ada.send('POST', `/orgs/${acme}/projects`, { name: 'Roadmap' })).json<{ id: string }>();

    // Through Acme's routes: Bob isn't a member, so Acme doesn't exist for him.
    for (const path of ['/members', '/projects', `/projects/${project.id}`, '/audit-events']) {
      expect((await bob.send('GET', `/orgs/${acme}${path}`)).statusCode).toBe(404);
    }
    // Through his own organization's routes: the WHERE clause doesn't find Acme's project.
    expect((await bob.send('GET', `/orgs/${globex}/projects/${project.id}`)).statusCode).toBe(404);
    expect((await bob.send('DELETE', `/orgs/${globex}/projects/${project.id}`)).statusCode).toBe(404);
    expect((await bob.send('GET', '/orgs/not-a-uuid/projects')).statusCode).toBe(404);

    expect((await ada.send('GET', `/orgs/${acme}/projects/${project.id}`)).json()).toMatchObject({ name: 'Roadmap' });
  });

  /** The organizations a ProjectsService was created for, while `run` ran. */
  async function projectsServicesCreated(run: () => Promise<unknown>) {
    const log = vi.spyOn(Logger.prototype, 'log');
    try {
      await run();
      return log.mock.calls.map(([message]) => String(message)).filter((m) => m.startsWith('Created for organization'));
    } finally {
      log.mockRestore();
    }
  }

  it('builds one ProjectsService per organization, and reuses it', async () => {
    const ada = await signUp('ada-durable');
    const initech = await createOrganization(ada, 'Initech');

    const created = await projectsServicesCreated(() =>
      Promise.all(Array.from({ length: 5 }, () => ada.send('GET', `/orgs/${initech}/projects`))),
    );

    expect(created).toEqual([`Created for organization ${initech}`]);
  });

  it("never serves one organization's requests from another's instance", async () => {
    const ada = await signUp('ada-two-orgs');
    const [hooli, piedPiper] = await Promise.all([
      createOrganization(ada, 'Hooli'),
      createOrganization(ada, 'Pied Piper'),
    ]);

    // Interleaved, at the same time: five projects in each organization.
    const created = await projectsServicesCreated(() =>
      Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          ada.send('POST', `/orgs/${i % 2 ? piedPiper : hooli}/projects`, { name: `Project ${i}` }),
        ),
      ),
    );

    expect(created.sort()).toEqual([hooli, piedPiper].sort().map((id) => `Created for organization ${id}`));
    for (const orgId of [hooli, piedPiper]) {
      const list = (await ada.send('GET', `/orgs/${orgId}/projects`)).json<{ orgId: string }[]>();
      expect(list).toHaveLength(5);
      expect(list.every((project) => project.orgId === orgId)).toBe(true);
    }
  });

  it('invites by email, with a link that works once, for its recipient only', async () => {
    const ada = await signUp('ada-inviter');
    const carol = await signUp('carol');
    const dave = await signUp('dave');
    const acme = await createOrganization(ada, 'Acme');

    expect((await ada.send('POST', `/orgs/${acme}/invitations`, { email: 'carol@example.com' })).statusCode).toBe(201);
    const mail = mailbox.assertSent({ to: 'carol@example.com', subject: 'Join Acme' });
    const token = mail.link('/invitations/accept').searchParams.get('token');

    // Someone the link was forwarded to can't use it.
    expect((await dave.send('POST', '/invitations/accept', { token })).statusCode).toBe(404);
    // Accepted twice at once: one request spends the token.
    const results = await Promise.all([1, 2].map(() => carol.send('POST', '/invitations/accept', { token })));
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 404]);

    expect((await carol.send('GET', `/orgs/${acme}/projects`)).statusCode).toBe(200);
    // A member doesn't invite, delete projects or change roles.
    expect((await carol.send('POST', `/orgs/${acme}/invitations`, { email: 'eve@example.com' })).statusCode).toBe(403);
    expect((await carol.send('PATCH', `/orgs/${acme}/members/${carol.id}`, { role: 'admin' })).statusCode).toBe(403);
  });

  it('never leaves an organization without an owner', async () => {
    const ada = await signUp('ada-owner');
    const bob = await signUp('bob-owner');
    // Ten organizations, each with two owners who step down at the same moment.
    const orgs = await Promise.all(Array.from({ length: 10 }, (_, i) => createOrganization(ada, `Org ${i}`)));
    await db.insert(memberships).values(orgs.map((orgId) => ({ orgId, userId: bob.id, role: 'owner' as const })));

    const results = await Promise.all(
      orgs.flatMap((orgId) => [
        ada.send('PATCH', `/orgs/${orgId}/members/${ada.id}`, { role: 'admin' }),
        bob.send('PATCH', `/orgs/${orgId}/members/${bob.id}`, { role: 'admin' }),
      ]),
    );

    for (const [i, orgId] of orgs.entries()) {
      expect([results[2 * i].statusCode, results[2 * i + 1].statusCode].sort()).toEqual([200, 409]);
      const owners = await db
        .select()
        .from(memberships)
        .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')));
      expect(owners).toHaveLength(1);
      // The refused demotion wrote nothing to the audit log.
      const changes = await db
        .select()
        .from(auditEvents)
        .where(and(eq(auditEvents.orgId, orgId), eq(auditEvents.action, 'member.role_changed')));
      expect(changes).toHaveLength(1);
    }
  });
  it('lets only current owners change owners', async () => {
    const ada = await signUp('ada-third');
    const bob = await signUp('bob-third');
    const carol = await signUp('carol-third');
    // Ten organizations with three owners each. Ada removes Bob while Bob demotes Ada.
    const orgs = await Promise.all(Array.from({ length: 10 }, (_, i) => createOrganization(ada, `Trio ${i}`)));
    await db
      .insert(memberships)
      .values(orgs.flatMap((orgId) => [bob.id, carol.id].map((userId) => ({ orgId, userId, role: 'owner' as const }))));

    const results = await Promise.all(
      orgs.flatMap((orgId) => [
        ada.send('DELETE', `/orgs/${orgId}/members/${bob.id}`),
        bob.send('PATCH', `/orgs/${orgId}/members/${ada.id}`, { role: 'member' }),
      ]),
    );

    // Whichever ran second was no longer allowed to: Bob had been removed, or Ada demoted.
    for (const [i] of orgs.entries()) {
      const statuses = [results[2 * i].statusCode, results[2 * i + 1].statusCode];
      expect(statuses.filter((status) => status < 300)).toHaveLength(1);
    }
  });
});
```

- **Pengujian tenant mencoba kedua jalur masuk.** Melalui URL milik Acme, guard menghentikan Bob. Melalui URL organisasinya sendiri, guard mengizinkannya masuk, dan hanya klausa `WHERE` yang memisahkan dirinya dari proyek milik Acme.
- **Pengujian durable provider menghitung service yang dibuat**, dengan melakukan spy pada `Logger`: lima request untuk satu organisasi membuat satu service, dan sepuluh request yang saling bersilangan untuk dua organisasi membuat satu service untuk masing-masing organisasi, sementara proyek setiap organisasi tetap terpisah. Jika `ProjectsService` dibuat request-scoped tetapi tidak durable, keduanya akan gagal karena menghasilkan satu service per request.
- **Pengujian race condition menjalankan sepuluh perlombaan sekaligus**, dua request per organisasi. Pada pengujian pertama, kedua pemilik turun jabatan; pengujian kemudian memeriksa database: tersisa satu pemilik di masing-masing organisasi, dan satu entri audit untuk satu penurunan jabatan yang benar-benar terjadi. Pada pengujian kedua, Ada menghapus Bob sementara Bob menurunkan jabatan Ada, dengan Carol sebagai pemilik ketiga, sehingga hanya pembacaan ulang peran pelaku (actor) yang dapat menghentikan request kedua.
- **Keanggotaan pemilik tambahan dimasukkan secara langsung**, untuk menyiapkan skenario race condition dalam satu statement. Semua hal yang diperiksa oleh pengujian tetap melalui API.

Buat database tersendiri karena pengujian ini mengosongkan (truncate) tabel, lalu jalankan. [Pengujian refresh-token store](/tutorials/rest-api-jwt-authentication#uji-aplikasi) dari tutorial JWT berlaku di sini tanpa perubahan, dan kedua berkas sama-sama mengosongkan tabel di database yang sama, jadi jalankan secara berurutan:

```bash
$ docker exec saas-db psql -U postgres -c "CREATE DATABASE saas_test"
$ TEST_DATABASE_URL=postgres://postgres:saas@localhost:5432/saas_test npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  11 passed (11)
```

Hapus `FOR UPDATE` dari `lock()`, dan kedua pengujian race condition akan gagal: kedua pemilik turun jabatan, dan sembilan atau sepuluh dari sepuluh organisasi berakhir tanpa pemilik. Pertahankan lock tetapi gunakan peran dari guard alih-alih peran yang dibaca `lock()`, dan pengujian kedua akan gagal: Bob terhapus, dan Ada tetap diturunkan jabatannya oleh Bob.

#### Daftar periksa produksi

Semua hal dalam [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) pada tutorial JWT berlaku di sini. Khusus untuk backend multi-tenant:

- **Letakkan setiap query milik tenant di balik organization id.** Aturan dalam tutorial ini adalah id tersebut berasal dari keanggotaan yang dimuat oleh guard, atau dari durable provider yang dibangun untuk parameter route yang sudah diperiksa guard, dan dimasukkan ke dalam klausa `WHERE` pada setiap statement. Tinjau query baru untuk memastikan hal ini, dan pertahankan pengujian seperti pengujian tenant di atas untuk setiap resource baru.
- **Pertimbangkan row-level security sebagai lapisan pertahanan kedua.** PostgreSQL dapat menolak baris milik tenant lain bahkan untuk query yang lupa menyertakan klausa `WHERE`, dengan policy pada `org_id` yang membaca pengaturan yang ditetapkan kode Anda per transaksi (`set_config('app.org_id', ..., true)`). Superuser melewatinya, begitu juga pemilik tabel kecuali tabel memaksakannya, sehingga aplikasi kemudian terhubung menggunakan role database tersendiri. Lihat [Row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
- **Lakukan rate-limit per tenant setelah pemeriksaan keanggotaan, bukan sebelumnya.** Guard milik throttler bersifat global, sehingga berjalan sebelum `OrganizationGuard` dan sebelum autentikasi. Tracker throttler yang menggunakan `:orgId` dari URL akan memungkinkan siapa pun, anggota maupun bukan, menghabiskan kuota suatu organisasi. Hitung per organisasi di tempat keanggotaan sudah diketahui: di dalam guard, atau di dalam service, dengan store yang dibagi oleh semua instance.
- **Kirim undangan dengan transport sungguhan, dan melalui outbox bila tidak boleh hilang.** `LogMailTransport` menuliskan tautan undangan ke dalam log; log dikirim dan disimpan, sehingga hanya cocok untuk pengembangan. Lihat [Kirim di produksi](/application/mail#mengirim-di-lingkungan-produksi) dan [Kirim setelah pesanan di-commit](/application/mail#kirim-setelah-pesanan-di-commit).
- **Hapus undangan yang kedaluwarsa.** Proses menerima undangan memang mengabaikannya, tetapi barisnya tetap berada di dalam tabel. Job harian dengan [`@nestjs/schedule`](/application/task-scheduling) yang menghapus baris yang melewati `expires_at` sudah cukup.
- **Jaga log audit tetap append-only.** Tidak ada bagian aplikasi yang memperbarui atau menghapus audit event. Berikan role database aplikasi hak akses `INSERT` dan `SELECT` saja pada `audit_events`, sehingga bug atau koneksi yang dicuri pun tidak dapat menulis ulang riwayat.
- **Jaga transaksi keanggotaan tetap singkat.** Transaksi tersebut menahan lock organisasi sampai di-commit. Tidak ada proses di dalamnya yang menunggu apa pun selain database, dan email undangan dikirim setelah commit; pertahankan pola seperti itu.
- **Berikan pasangan kunci Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian mencatat setiap request beserta trace dari span-nya, termasuk statement SQL. Untuk melihat pengguna dan tenant mana yang terdampak, opsi `getUserId` mengisi tampilan **Users** dengan aktivitas per pengguna (lihat [Mengaitkan pengguna dengan telemetri](/observability/sdk#mengaitkan-pengguna-dengan-telemetri)), dan sebuah tag pada span request, yang ditambahkan dengan `TracerService`, membuat organization id terlihat di dashboard (lihat [Tag dan atribut kustom](/observability/sdk#tag-dan-atribut-kustom)).

#### Langkah selanjutnya

- Berikan izin yang lebih terperinci untuk setiap peran, per baris data: [Authorization](/security/authorization).
- Kirim undangan dari antrean (queue), dengan percobaan ulang (retry), di luar request: [Mail](/application/mail) dan [Queues](/application/queues).
- Izinkan anggota masuk dengan Google, atau dengan direktori Microsoft perusahaan mereka: [Authentication](/security/authentication#tambahkan-sign-in-with-google).
- Lihat aktivitas per tenant, route yang lambat, dan error di produksi: [Observability](/observability/overview).
- Bangun backend e-commerce di atas fondasi yang sama: [Build an e-commerce backend](/tutorials/ecommerce-backend).
