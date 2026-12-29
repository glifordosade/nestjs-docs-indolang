### Membangun API manajemen proyek di Node.js

Bangun API manajemen proyek di Node.js dengan NestJS: proyek, tugas dan komentar, izin per record, pembaruan langsung melalui SSE, dan pengingat tenggat waktu.

API ini melayani alat manajemen proyek untuk tim: proyek dengan anggota, tugas dengan status, penanggung jawab (assignee) dan tenggat waktu, komentar, pembaruan langsung di browser, serta pengingat sebelum tugas jatuh tempo. Sebagian besarnya adalah CRUD. Bagian yang bukan CRUD adalah ketika beberapa orang bekerja pada record yang sama secara bersamaan, sehingga tutorial ini memfokuskan pembahasan di sana: izin yang diperiksa terhadap setiap record, perubahan status yang tidak dapat saling menimpa, daftar tugas yang melakukan pagination dengan benar saat datanya berubah, dan stream yang hanya membawa proyek milik pengguna sendiri.

Pada akhirnya, API ini akan:

- Memeriksa setiap request terhadap record yang disentuhnya, dengan policy [`@nestjs/authorization`](/security/authorization): anggota proyek dapat membaca, assignee atau admin proyek mengubah tugas, dan hanya penulisnya yang dapat mengedit komentar. Seseorang di luar proyek mendapatkan 404 untuk semua yang ada di dalamnya.
- Memindahkan tugas di antara `todo`, `in_progress` dan `done` dengan pembaruan bersyarat, sehingga dua orang yang memindahkan kartu yang sama secara bersamaan tidak dapat sama-sama berhasil.
- Menampilkan daftar tugas proyek yang difilter berdasarkan status, assignee dan tenggat waktu, dengan keyset pagination dan indeks untuk setiap cara daftar tersebut dibaca.
- Mendorong setiap perubahan ke anggota proyek melalui [Server-Sent Events](/http/server-sent-events), yang dipasok oleh [`@nestjs/event-emitter`](/application/events).
- Mengingatkan assignee tentang tugas yang jatuh tempo dalam satu hari, dari scheduled job yang berjalan pada satu instance dengan [`@nestjs/locks`](/reliability/locks).
- Membuktikan race condition, stream dan pengingat dalam pengujian terhadap PostgreSQL.

Tutorial ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna dengan access dan refresh token, memvalidasi request dengan Zod, serta menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan ulang bagian-bagian tersebut.

Berikut adalah endpoint-endpoint yang ada, beserta bagian yang menambahkan masing-masing endpoint:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/project-management-api#mulai-dari-api-jwt) |
| `POST /projects`, `GET /projects`, `GET /projects/:projectId/members`, `POST /projects/:projectId/members` | [Bagikan proyek dengan anggotanya](/tutorials/project-management-api#bagikan-proyek-dengan-anggotanya) |
| `POST /projects/:projectId/tasks`, `GET /projects/:projectId/tasks`, `GET /tasks/:id`, `PATCH /tasks/:id`, `POST /tasks/:id/status` | [Tambahkan tugas](/tutorials/project-management-api#tambahkan-tugas) |
| `GET /tasks/:taskId/comments`, `POST /tasks/:taskId/comments`, `PATCH /comments/:id` | [Komentar pada tugas](/tutorials/project-management-api#mengomentari-tugas) |
| `GET /projects/:projectId/events` | [Alirkan perubahan dengan server-sent events](/tutorials/project-management-api#melakukan-stream-perubahan-dengan-server-sent-events) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-project-management-api](https://github.com/nestjs/example-project-management-api), lengkap dengan pengujian dan workflow CI-nya.

#### Mulai dari API JWT

Buat proyeknya, dan instal semua yang digunakan oleh tutorial ini. Ini adalah package dari tutorial JWT ditambah `@nestjs/authorization`, `@nestjs/event-emitter`, `@nestjs/schedule` dan `@nestjs/locks`:

```bash
$ npm i -g @nestjs/cli
$ nest new projects-api --minimal
$ cd projects-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/authorization @nestjs/event-emitter @nestjs/schedule @nestjs/locks @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas ini dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/config.ts`, `src/main.ts`, `drizzle.config.ts` dan `vitest.config.e2e.ts`
- semua yang berada di bawah `src/auth/`, `src/users/` dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Tinggalkan `src/notes/` dan folder `drizzle/` dari tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri, di bagian berikutnya. Ganti nama notes menjadi projects di tempat-tempat yang menyebutkannya: `realm` di `JwtAuth` dan judul dokumen OpenAPI di `main.ts`. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Terakhir, tambahkan URL database dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT, dengan database milik aplikasi sendiri:

```bash
$ docker run -d --name projects-db -e POSTGRES_PASSWORD=projects -e POSTGRES_DB=projects -p 5432:5432 postgres:17
```

URL-nya dimasukkan ke `.env`, di samping signing secret:

```bash
DATABASE_URL=postgres://postgres:projects@localhost:5432/projects
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Menambahkan anggota ke proyek dilakukan melalui email, jadi `UsersRepository` mendapatkan method yang mencari pengguna berdasarkan alamat emailnya:

```typescript
@@filename(src/users/users.repository)
// ...
  async findByEmail(email: string): Promise<User | null> {
    const [user] = await this.db.select(columns).from(users).where(eq(users.email, normalize(email)));
    return user ?? null;
  }
```

#### Rancang schema

Seluruh schema, dalam satu berkas. Tabel users dan refresh tokens berasal dari tutorial JWT:

```typescript
@@filename(src/database/schema)
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  foreignKey,
  index,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const ms = (name: string) => timestamp(name, { withTimezone: true, mode: 'date', precision: 3 });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const projectMembers = pgTable(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['admin', 'member'] }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    // "My projects" looks memberships up by user.
    index('project_members_user_id_idx').on(table.userId),
  ],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status', { enum: ['todo', 'in_progress', 'done'] }).notNull().default('todo'),
    assigneeId: uuid('assignee_id'),
    dueAt: at('due_at'),
    remindedAt: at('reminded_at'),
    // To the millisecond, like a JavaScript Date, so a page cursor round-trips exactly.
    createdAt: ms('created_at').notNull().defaultNow(),
    updatedAt: ms('updated_at').notNull().defaultNow(),
  },
  (table) => [
    // The assignee is a member of the task's project, whatever the application does.
    foreignKey({
      name: 'tasks_assignee_is_member_fk',
      columns: [table.projectId, table.assigneeId],
      foreignColumns: [projectMembers.projectId, projectMembers.userId],
    }),
    // One index per way the list is read: all tasks, by status, by assignee.
    index('tasks_project_id_created_at_idx').on(table.projectId, table.createdAt, table.id),
    index('tasks_project_id_status_created_at_idx').on(table.projectId, table.status, table.createdAt, table.id),
    index('tasks_project_id_assignee_id_created_at_idx').on(
      table.projectId,
      table.assigneeId,
      table.createdAt,
      table.id,
    ),
    // The reminder job's scan: open tasks that haven't been reminded yet.
    index('tasks_due_at_unreminded_idx')
      .on(table.dueAt)
      .where(sql`${table.remindedAt} is null and ${table.status} <> 'done'`),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (table) => [index('comments_task_id_created_at_idx').on(table.taskId, table.createdAt)],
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

// What @nestjs/locks keeps, through DrizzleLockStore: one row per lock key.
export const locks = pgTable('locks', {
  key: text('key').primaryKey(),
  /** The holder's id; null once released. */
  owner: text('owner'),
  fencingToken: bigint('fencing_token', { mode: 'number' }).notNull(),
  /** On the database's clock: every instance agrees on it. */
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

/** Fencing tokens for every key: a sequence never goes back, so they only grow. */
export const locksFencingTokenSeq = pgSequence('locks_fencing_token_seq');

export type Project = typeof projects.$inferSelect;
export type Membership = typeof projectMembers.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Comment = typeof comments.$inferSelect;
```

- **Keanggotaan adalah sebuah baris di `project_members`**, dengan key berupa proyek dan pengguna, serta peran pengguna dalam proyek tersebut: `admin` atau `member`. Peran melekat pada keanggotaan, bukan pada pengguna, sehingga Ada dapat mengelola satu proyek dan menjadi anggota di proyek lain.
- **Assignee adalah seorang anggota, melalui foreign key.** `tasks_assignee_is_member_fk` mengarahkan `(project_id, assignee_id)` ke `project_members`, sehingga PostgreSQL menolak tugas yang ditugaskan kepada seseorang di luar proyeknya, apa pun yang dilakukan oleh kode. Ketika `assignee_id` bernilai null, key tersebut tidak diperiksa, dan tugas tersebut belum ditugaskan.
- **`created_at` pada tugas disimpan hingga ketelitian milidetik.** Cursor halaman daftar membawanya, dan `Date` di JavaScript menyimpan milidetik sementara default PostgreSQL adalah mikrodetik. Cursor yang membuang mikrodetik akan melewati tugas-tugas yang dibuat dalam milidetik yang sama; [Melakukan pagination pada daftar](/tutorials/project-management-api#melakukan-paginasi-pada-daftar) menjelaskannya.
- **Setiap cara daftar tugas dibaca memiliki indeks**: semua tugas dalam proyek, tugas dengan status tertentu, dan tugas milik seorang assignee, masing-masing dalam urutan yang dilalui saat daftar dipaginasi. Job pengingat memiliki partial index sendiri, yang hanya menyimpan tugas terbuka yang belum pernah diingatkan, sehingga ukurannya tetap kecil berapa pun banyaknya tugas yang sudah selesai.
- **`locks` dan sequence-nya digunakan untuk `@nestjs/locks`**, yang menyimpan lease-nya di database aplikasi. Keduanya adalah tabel dari [Simpan lock di database Anda](/reliability/locks#simpan-lock-di-database-anda).

Hasilkan migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=projects
$ npx drizzle-kit migrate
```

#### Bagikan proyek dengan anggotanya

Daftarkan module yang ditambahkan tutorial ini di root module, bersama feature module dari bagian-bagian berikutnya:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { DrizzleModule } from '@nestjs/drizzle';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { LocksModule } from '@nestjs/locks';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { ActivityModule } from './activity/activity.module.js';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { DrizzleLockStore } from './database/drizzle-lock.store.js';
import { HealthModule } from './health/health.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'projects-api',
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
          issuer: 'projects-api',
          audience: 'projects-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    // After AuthenticationModule: its guard reads the user that authentication sets.
    AuthorizationModule.forRoot(),
    // `task.*` and `comment.*` listeners need wildcards.
    EventEmitterModule.forRoot({ wildcard: true }),
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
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
    ProjectsModule,
    TasksModule,
    ActivityModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    DrizzleLockStore,
  ],
})
export class AppModule {}
```

- `AuthorizationModule` ditempatkan tepat setelah `AuthenticationModule`. Keduanya mendaftarkan global guard, dan guard authorization membutuhkan pengguna yang ditetapkan oleh authentication. Guard-nya **menolak secara default**: sebuah route hanya berjalan jika ia mendeklarasikan siapa yang boleh memanggilnya, dengan `@Can()`, `@Can.Anyone()`, atau `@Public()`. Route-route dari tutorial JWT di bawah `/auth` dan `/health` sudah diberi `@Public()`.
- `EventEmitterModule` mengaktifkan wildcard, untuk listener milik stream. `ScheduleModule` dan `LocksModule` menjalankan job pengingat, dan `DrizzleLockStore` menyimpan lease job tersebut di PostgreSQL. Keduanya akan dibahas di bagiannya masing-masing di bawah.

`GET /me` ditujukan bagi pengguna mana pun yang sudah masuk:

```typescript
@@filename(src/users/me.controller)
import { Can } from '@nestjs/authorization';
// ...

@Can.Anyone()
@Controller('me')
export class MeController {
  // ...
}
```

##### Policy pada keanggotaan

Siapa yang boleh melakukan apa di dalam sebuah proyek bergantung pada keanggotaan pengguna tersebut di dalamnya, sehingga policy proyek menerima keanggotaan sebagai record-nya:

```typescript
@@filename(src/projects/project.policy)
import { Policy } from '@nestjs/authorization';
import type { Membership } from '../database/schema.js';
import type { User } from '../users/user.js';

/** `membership` is the user's membership of the project, or `null` if they have none. */
@Policy()
export class ProjectPolicy {
  // Members see the project, its tasks and their comments.
  view(user: User, membership: Membership | null) {
    return membership?.userId === user.id;
  }

  // Admins add members.
  manage(user: User, membership: Membership | null) {
    return membership?.userId === user.id && membership.role === 'admin';
  }
}
```

Ability-nya menerima `User`, bukan `User | null`: setiap route pada API ini mewajibkan pengguna yang sudah masuk. Service memanggilnya setelah memuat keanggotaan, seperti yang dilakukan bab authorization pada [memeriksa order record demi record](/security/authorization#memeriksa-pesanan-per-record). `MembershipsService` memuat keanggotaan pengguna dan memeriksanya, untuk setiap service yang bekerja di dalam sebuah proyek:

```typescript
@@filename(src/projects/memberships.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectMembers, type Membership } from '../database/schema.js';
import type { User } from '../users/user.js';
import { ProjectPolicy } from './project.policy.js';

@Injectable()
export class MembershipsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly authorizationService: AuthorizationService,
  ) {}

  /** The user's membership of the project. A project they may not see is a 404, as if it didn't exist. */
  async access(user: User, projectId: string): Promise<Membership | null> {
    const [membership = null] = await this.db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, user.id)));
    await this.check(user, membership, 'Project not found');
    return membership;
  }

  /** Throws a 404 with `message` unless `membership` lets the user see its project. */
  async check(user: User, membership: Membership | null, message: string): Promise<void> {
    if (!(await this.authorizationService.can(ProjectPolicy, 'view', user, membership))) {
      throw new NotFoundException(message);
    }
  }
}
```

Pengguna yang bukan anggota proyek mendapatkan 404 untuk proyek tersebut, jawaban yang sama seperti untuk proyek yang tidak ada; respons 403 akan mengonfirmasi bahwa proyek tersebut ada. `can()` menghasilkan `false` saat ditolak alih-alih melempar exception, sehingga service melempar 404 sendiri. Anggota yang tidak diizinkan melakukan sesuatu mendapatkan 403 dari `authorize()`, yang oleh [module authorization diubah menjadi `ForbiddenException`](/security/authorization#bedakan-tamu-dari-pengguna-yang-dilarang-dan-ekspos-izin): mereka tahu proyek itu ada, dan masuk kembali tidak akan membantu.

##### Proyek dan anggota

Sebuah proyek memiliki nama, dan seorang anggota ditambahkan melalui email, sebagai admin atau member:

```typescript
@@filename(src/projects/projects.schemas)
import { z } from 'zod';

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
});
export type CreateProjectDto = z.infer<typeof createProjectSchema>;

export const addMemberSchema = z.object({
  email: z.email(),
  role: z.enum(['admin', 'member']).default('member'),
});
export type AddMemberDto = z.infer<typeof addMemberSchema>;
```

Service membuat proyek dan menampilkan daftar anggotanya, serta memeriksa policy proyek sebelum menambahkan anggota:

```typescript
@@filename(src/projects/projects.service)
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { projectMembers, projects, users } from '../database/schema.js';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';
import { MembershipsService } from './memberships.service.js';
import { ProjectPolicy } from './project.policy.js';
import type { AddMemberDto, CreateProjectDto } from './projects.schemas.js';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly memberships: MembershipsService,
    private readonly authorizationService: AuthorizationService,
    private readonly usersRepository: UsersRepository,
  ) {}

  /** Creates the project with its creator as its first admin, or neither. */
  create(user: User, dto: CreateProjectDto) {
    return this.db.transaction(async (tx) => {
      const [project] = await tx.insert(projects).values(dto).returning();
      await tx.insert(projectMembers).values({ projectId: project.id, userId: user.id, role: 'admin' });
      return { ...project, role: 'admin' as const };
    });
  }

  /** The projects the user is a member of, with their role in each. */
  findMine(user: User) {
    return this.db
      .select({ id: projects.id, name: projects.name, createdAt: projects.createdAt, role: projectMembers.role })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(eq(projectMembers.userId, user.id))
      .orderBy(asc(projects.name));
  }

  async members(user: User, projectId: string) {
    await this.memberships.access(user, projectId);
    return this.db
      .select({ userId: users.id, email: users.email, role: projectMembers.role })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, projectId))
      .orderBy(asc(users.email));
  }

  async addMember(user: User, projectId: string, { email, role }: AddMemberDto) {
    const membership = await this.memberships.access(user, projectId);
    await this.authorizationService.authorize(ProjectPolicy, 'manage', user, membership);
    const member = await this.usersRepository.findByEmail(email);
    if (!member) {
      throw new NotFoundException('No user with this email');
    }
    const [added] = await this.db
      .insert(projectMembers)
      .values({ projectId, userId: member.id, role })
      .onConflictDoNothing()
      .returning();
    if (!added) {
      throw new ConflictException('Already a member');
    }
    return { userId: member.id, email: member.email, role: added.role };
  }
}
```

- **Proyek dan admin pertamanya dibuat dalam satu transaksi.** Proyek tanpa anggota tidak akan terlihat oleh siapa pun, dan tidak ada seorang pun yang bisa menambahkan anggota.
- **`addMember()` memeriksa `manage` terhadap keanggotaan pemanggil sendiri**: ia memuatnya dengan `access()`, yang juga mengembalikan 404 kepada non-anggota, lalu menanyakan ke policy apakah keanggotaan tersebut adalah milik seorang admin.
- **Menambahkan seseorang dua kali menghasilkan 409**, dari `onConflictDoNothing()` pada primary key keanggotaan: dari dua admin yang menambahkan pengguna yang sama secara bersamaan, satu berhasil menambahkannya dan yang lainnya mengetahui bahwa pengguna tersebut sudah ada. Mengubah peran tidak dibahas dalam tutorial ini, karena memiliki aturannya sendiri: sebuah proyek harus selalu memiliki setidaknya seorang admin.

Setiap route memeriksa izin di dalam service, sehingga controller mendeklarasikan `@Can.Anyone()`. Tanpa ini, guard authorization akan menolak semuanya:

```typescript
@@filename(src/projects/projects.controller)
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import type { User } from '../users/user.js';
import { addMemberSchema, createProjectSchema, type AddMemberDto, type CreateProjectDto } from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

const projectId = { schema: z.uuid() };

// Every route checks the caller's membership in the service.
@Can.Anyone()
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  create(@CurrentUser() user: User, @Body({ schema: createProjectSchema }) dto: CreateProjectDto) {
    return this.projectsService.create(user, dto);
  }

  @Get()
  findMine(@CurrentUser() user: User) {
    return this.projectsService.findMine(user);
  }

  @Get(':projectId/members')
  members(@CurrentUser() user: User, @Param('projectId', projectId) id: string) {
    return this.projectsService.members(user, id);
  }

  @Post(':projectId/members')
  addMember(
    @CurrentUser() user: User,
    @Param('projectId', projectId) id: string,
    @Body({ schema: addMemberSchema }) dto: AddMemberDto,
  ) {
    return this.projectsService.addMember(user, id, dto);
  }
}
```

Module projects mendaftarkan controller, service, dan policy, serta mengekspor keanggotaan untuk module-module lainnya:

```typescript
@@filename(src/projects/projects.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { MembershipsService } from './memberships.service.js';
import { ProjectPolicy } from './project.policy.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [UsersModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, MembershipsService, ProjectPolicy],
  exports: [MembershipsService],
})
export class ProjectsModule {}
```

`ProjectsModule` mengekspor `MembershipsService`, untuk tugas, komentar, dan stream.

#### Tambahkan tugas

Schema request:

```typescript
@@filename(src/tasks/tasks.schemas)
import { z } from 'zod';

const title = z.string().trim().min(1).max(200);
const description = z.string().max(10_000);
const status = z.enum(['todo', 'in_progress', 'done']);
// An instant with its offset, such as 2026-12-01T17:00:00Z.
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const createTaskSchema = z.object({
  title,
  description: description.default(''),
  assigneeId: z.uuid().optional(),
  dueAt: instant.optional(),
});
export type CreateTaskDto = z.infer<typeof createTaskSchema>;

// `null` unassigns a task or clears its due date. Strict: a `status` here is a 400, not ignored.
export const updateTaskSchema = z
  .strictObject({ title, description, assigneeId: z.uuid().nullable(), dueAt: instant.nullable() })
  .partial();
export type UpdateTaskDto = z.infer<typeof updateTaskSchema>;

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(5_000),
});
export type CommentDto = z.infer<typeof commentSchema>;

// The client says which status it moves the task from: the status it showed the user.
export const moveTaskSchema = z
  .object({ from: status, to: status })
  .refine(({ from, to }) => from !== to, { message: 'from and to must differ', path: ['to'] });
export type MoveTaskDto = z.infer<typeof moveTaskSchema>;

export interface TaskCursor {
  createdAt: string;
  id: string;
}

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

/** The position after the last task of a page, opaque to the client. */
export const encodeCursor = ({ createdAt, id }: { createdAt: Date; id: string }) =>
  Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');

const cursor = z.string().max(200).transform((value, ctx): TaskCursor => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, 'base64url').toString());
  } catch {}
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
    return z.NEVER;
  }
  const [createdAt, id] = parsed.data;
  return { createdAt, id };
});

export const listTasksQuerySchema = z.object({
  status: status.optional(),
  assigneeId: z.uuid().optional(),
  dueBefore: instant.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  after: cursor.optional(),
});
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;
```

- **`assigneeId` dan `dueAt` menerima `null` dalam pembaruan**, yang membatalkan penugasan tugas atau menghapus tenggat waktunya. Field lainnya tidak nullable: judul `null` akan menghasilkan 400.
- **Schema pembaruan bersifat strict.** `z.strictObject()` menolak key yang tidak dikenalinya, sehingga `PATCH` dengan `status` menghasilkan 400 yang menyebutkan nama key tersebut, alih-alih 200 yang diam-diam mengabaikannya. Perubahan status memiliki endpoint-nya sendiri.
- **Waktu (instant) membawa offset-nya.** `z.iso.datetime()` dengan opsi `offset` menerima `2026-12-01T17:00:00+01:00` dan `2026-12-01T16:00:00Z`, serta menolak tanggal tanpa waktu, yang zona waktunya hanya bisa ditebak.
- **Cursor bersifat opaque bagi klien**, berupa string base64url, dan divalidasi seperti input lainnya: cursor yang tidak dapat didekode menjadi timestamp dan id akan menghasilkan 400.

##### Siapa yang boleh mengubah tugas

Setiap anggota dapat menambahkan tugas dan komentar. Mengubah tugas hanya diperuntukkan bagi assignee dan admin proyeknya, yang bergantung pada tugas serta keanggotaan pengguna di proyeknya, sehingga ability menerima keduanya:

```typescript
@@filename(src/tasks/task.policy)
import { Policy } from '@nestjs/authorization';
import type { Membership, Task } from '../database/schema.js';
import type { User } from '../users/user.js';

@Policy()
export class TaskPolicy {
  // The assignee or a project admin changes a task. `membership` is the user's, in the task's project.
  update(user: User, task: Task, membership: Membership | null) {
    if (membership?.userId !== user.id || membership.projectId !== task.projectId) {
      return false;
    }
    return membership.role === 'admin' || task.assigneeId === user.id;
  }
}
```

Service memuat setiap tugas beserta keanggotaan pengguna di proyeknya dalam satu query, lalu memeriksa policy terhadap data yang dimuat:

```typescript
@@filename(src/tasks/tasks.service)
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectDrizzle } from '@nestjs/drizzle';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DatabaseError } from 'pg';
import type { ProjectActivity } from '../activity/project-activity.js';
import { projectMembers, tasks, type Task } from '../database/schema.js';
import { MembershipsService } from '../projects/memberships.service.js';
import type { User } from '../users/user.js';
import { TaskPolicy } from './task.policy.js';
import {
  encodeCursor,
  type CreateTaskDto,
  type ListTasksQuery,
  type MoveTaskDto,
  type UpdateTaskDto,
} from './tasks.schemas.js';

@Injectable()
export class TasksService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly memberships: MembershipsService,
    private readonly authorizationService: AuthorizationService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** Any member adds a task to the project. */
  async create(user: User, projectId: string, dto: CreateTaskDto): Promise<Task> {
    await this.memberships.access(user, projectId);
    const [task] = await this.db
      .insert(tasks)
      .values({ ...dto, projectId })
      .returning()
      .catch(assigneeNotMember);
    this.emit({ type: 'task.created', projectId, data: task });
    return task;
  }

  /** A page of the project's tasks, newest first. */
  async list(user: User, projectId: string, { status, assigneeId, dueBefore, limit, after }: ListTasksQuery) {
    await this.memberships.access(user, projectId);
    const rows = await this.db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, projectId),
          status ? eq(tasks.status, status) : undefined,
          assigneeId ? eq(tasks.assigneeId, assigneeId) : undefined,
          dueBefore ? lt(tasks.dueAt, dueBefore) : undefined,
          // Keyset pagination: the tasks after the cursor's, in the index's order.
          after
            ? sql`(${tasks.createdAt}, ${tasks.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(limit + 1);
    const items = rows.slice(0, limit);
    return { items, nextCursor: rows.length > limit ? encodeCursor(items[items.length - 1]) : null };
  }

  async findOne(user: User, id: string): Promise<Task> {
    return (await this.load(user, id)).task;
  }

  /** The assignee or an admin changes the task's fields. */
  async update(user: User, id: string, dto: UpdateTaskDto): Promise<Task> {
    const { task, membership } = await this.load(user, id);
    await this.authorizationService.authorize(TaskPolicy, 'update', user, task, membership);
    const [updated] = await this.db
      .update(tasks)
      // A new due date gets a new reminder.
      .set({ ...dto, remindedAt: dto.dueAt === undefined ? undefined : null, updatedAt: new Date() })
      .where(eq(tasks.id, id))
      .returning()
      .catch(assigneeNotMember);
    if (!updated) {
      throw new NotFoundException('Task not found');
    }
    this.emit({ type: 'task.updated', projectId: updated.projectId, data: updated });
    return updated;
  }

  /** Moves the task from the status the client saw to another, or answers 409 if it has moved since. */
  async move(user: User, id: string, { from, to }: MoveTaskDto): Promise<Task> {
    const { task, membership } = await this.load(user, id);
    await this.authorizationService.authorize(TaskPolicy, 'update', user, task, membership);
    // Conditional: of two moves from the same status, one wins.
    const [moved] = await this.db
      .update(tasks)
      .set({ status: to, updatedAt: new Date() })
      .where(and(eq(tasks.id, id), eq(tasks.status, from)))
      .returning();
    if (!moved) {
      throw new ConflictException(`Task is no longer ${from}`);
    }
    this.emit({ type: 'task.updated', projectId: moved.projectId, data: moved });
    return moved;
  }

  /** The task with the user's membership of its project, in one query. */
  async load(user: User, id: string) {
    const [row] = await this.db
      .select({ task: tasks, membership: projectMembers })
      .from(tasks)
      .leftJoin(projectMembers, and(eq(projectMembers.projectId, tasks.projectId), eq(projectMembers.userId, user.id)))
      .where(eq(tasks.id, id));
    if (!row) {
      throw new NotFoundException('Task not found');
    }
    // A task in a project the user isn't in is as missing as one that doesn't exist.
    await this.memberships.check(user, row.membership, 'Task not found');
    return row;
  }

  private emit(activity: ProjectActivity) {
    this.eventEmitter.emit(activity.type, activity);
  }
}

/** The assignee foreign key's violation as a 400, rather than a 500. */
function assigneeNotMember(error: unknown): never {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof DatabaseError && cause.constraint === 'tasks_assignee_is_member_fk') {
    throw new BadRequestException('The assignee is not a member of this project');
  }
  throw error;
}
```

- **`load()` adalah satu query**: tugas yang di-left join dengan baris pemanggil di `project_members`. Tugas yang tidak ada dan tugas di proyek orang lain menghasilkan 404 yang sama.
- **Emitter dipanggil setelah operasi tulis selesai**, sehingga tidak ada yang mengumumkan perubahan yang ditolak oleh basis data. Stream yang mendengarkannya dibahas di [bagian tersendiri](/tutorials/project-management-api#melakukan-stream-perubahan-dengan-server-sent-events).
- **Assignee di luar proyek menghasilkan 400.** Foreign key menolak operasi tulis tersebut, dan `assigneeNotMember()` mengubah pelanggaran constraint itu menjadi `BadRequestException`. Drizzle membungkus error driver, sehingga nama constraint berada di property `cause`-nya. Error basis data lainnya tetap dikirim ke klien sebagai 500 sebagaimana mestinya.
- **Tenggat waktu baru menghapus `reminded_at`**, sehingga assignee juga diingatkan tentang tanggal yang baru.

##### Memindahkan tugas tanpa kehilangan perubahan

Dua orang melihat papan yang sama. Bob menyeret tugas dari `todo` ke `in_progress` dan, pada saat yang sama, Ada menyeretnya dari `todo` ke `done`. Dengan `UPDATE` yang hanya mengatur status, kedua request berhasil, yang terakhir menang, dan salah satu dari mereka melihat papan yang keliru tanpa menyadarinya.

Karena itu, klien menyebutkan status **asal** saat memindahkan tugas: status yang ditampilkannya kepada pengguna. `move()` menjadikan hal tersebut sebagai kondisi pada `UPDATE`-nya, dan jika tugas telah berpindah dari status itu sementara waktu, statement tersebut tidak mengubah apa pun dan klien menerima 409, yang memberi tahu klien untuk memuat ulang tugas dan membiarkan pengguna memutuskan kembali. Status diperiksa pada statement yang menulis, bukan pada pembacaan sebelumnya di policy: PostgreSQL mengunci baris untuk pembaruan tersebut, sehingga dari sepuluh pemindahan dari `todo` secara bersamaan, tepat satu yang mendapati tugas masih berada di `todo`. [Pengujian](/tutorials/project-management-api#uji) di bagian akhir menjalankan kesepuluh pemindahan tersebut.

##### Melakukan paginasi pada daftar

`list()` membaca satu halaman tugas milik suatu proyek, diurutkan dari yang terbaru, dengan filter apa pun. Daftar ini melakukan paginasi menggunakan **cursor**, bukan offset. Dengan `offset=20`, tugas yang dibuat saat pengguna membaca halaman pertama menggeser setiap tugas ke bawah sebanyak satu posisi, sehingga halaman kedua mengulang satu tugas; dan PostgreSQL harus membaca serta membuang setiap baris sebelum offset, sehingga halaman yang dalam menjadi lebih lambat. Sebaliknya, cursor menamai tugas terakhir pada halaman tersebut melalui `created_at` dan id-nya, dan halaman berikutnya berisi tugas-tugas yang terurut setelahnya:

```sql
(created_at, id) < ($1, $2)  -- ORDER BY created_at DESC, id DESC
```

Id disertakan di dalam cursor karena `created_at` saja tidak unik: tugas-tugas yang dimasukkan oleh satu statement memiliki nilai yang sama. Dan `created_at` pada cursor harus sama persis dengan yang tersimpan, itulah sebabnya kolom tersebut disimpan hingga presisi milidetik. Dengan presisi bawaan PostgreSQL, tugas yang dibuat pada `21:54:53.387412` akan mendapatkan cursor `21:54:53.387`, sehingga tugas-tugas pada milidetik tersebut yang terurut setelahnya tidak akan pernah muncul di halaman.

`WHERE` dan `ORDER BY` pada query cocok dengan sebuah indeks, sehingga PostgreSQL hanya membaca satu halaman entri indeks seberapa dalam pun halamannya, dengan cursor berada di dalam kondisi indeks. Dengan 100.000 tugas di 50 proyek, `EXPLAIN` menunjukkan setiap daftar membaca indeksnya sendiri secara mundur: `tasks_project_id_status_created_at_idx` untuk kolom `todo` pada papan, `tasks_project_id_assignee_id_created_at_idx` untuk tugas milik assignee, dan `tasks_project_id_created_at_idx` untuk halaman berikutnya dari keseluruhan daftar. Pemindaian pada job pengingat menggunakan `tasks_due_at_unreminded_idx`.

`dueBefore` memfilter baris yang dikembalikan oleh setiap indeks, alih-alih memiliki indeksnya sendiri: filter ini mempersempit daftar, tetapi daftar yang diurutkan berdasarkan tenggat waktu memerlukan cursor pada kolom yang dapat bernilai null. Daftar yang melakukan paginasi berdasarkan tenggat waktu menggunakan teknik yang sama dengan `(due_at, id)` serta indeks yang sesuai.

```typescript
@@filename(src/tasks/tasks.controller)
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import type { User } from '../users/user.js';
import {
  createTaskSchema,
  listTasksQuerySchema,
  moveTaskSchema,
  updateTaskSchema,
  type CreateTaskDto,
  type ListTasksQuery,
  type MoveTaskDto,
  type UpdateTaskDto,
} from './tasks.schemas.js';
import { TasksService } from './tasks.service.js';

const uuid = { schema: z.uuid() };

// Every route checks the caller's permissions in the service, against the task.
@Can.Anyone()
@Controller()
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post('projects/:projectId/tasks')
  create(
    @CurrentUser() user: User,
    @Param('projectId', uuid) projectId: string,
    @Body({ schema: createTaskSchema }) dto: CreateTaskDto,
  ) {
    return this.tasksService.create(user, projectId, dto);
  }

  @Get('projects/:projectId/tasks')
  list(
    @CurrentUser() user: User,
    @Param('projectId', uuid) projectId: string,
    @Query({ schema: listTasksQuerySchema }) query: ListTasksQuery,
  ) {
    return this.tasksService.list(user, projectId, query);
  }

  @Get('tasks/:id')
  findOne(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.tasksService.findOne(user, id);
  }

  @Patch('tasks/:id')
  update(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body({ schema: updateTaskSchema }) dto: UpdateTaskDto) {
    return this.tasksService.update(user, id, dto);
  }

  @Post('tasks/:id/status')
  @HttpCode(200)
  move(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body({ schema: moveTaskSchema }) dto: MoveTaskDto) {
    return this.tasksService.move(user, id, dto);
  }
}
```

`POST /tasks/:id/status` mengubah tugas yang sudah ada, sehingga mengembalikan 200 alih-alih 201.

#### Mengomentari tugas

Hanya penulisnya yang dapat mengedit komentar. Data record tersebut sudah cukup untuk itu, sehingga ability hanya menerima komentar:

```typescript
@@filename(src/tasks/comment.policy)
import { Policy } from '@nestjs/authorization';
import type { Comment } from '../database/schema.js';
import type { User } from '../users/user.js';

@Policy()
export class CommentPolicy {
  // Only its author edits a comment: an admin can't edit someone else's either.
  edit(user: User, comment: Comment) {
    return comment.authorId === user.id;
  }
}
```

Schema body-nya, `commentSchema`, berada di `tasks.schemas.ts` di atas. Service-nya:

```typescript
@@filename(src/tasks/comments.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectDrizzle } from '@nestjs/drizzle';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { ProjectActivity } from '../activity/project-activity.js';
import { comments, projectMembers, tasks, type Comment } from '../database/schema.js';
import { MembershipsService } from '../projects/memberships.service.js';
import type { User } from '../users/user.js';
import { CommentPolicy } from './comment.policy.js';
import type { CommentDto } from './tasks.schemas.js';
import { TasksService } from './tasks.service.js';

@Injectable()
export class CommentsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly tasksService: TasksService,
    private readonly memberships: MembershipsService,
    private readonly authorizationService: AuthorizationService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** The task's comments, oldest first, for members of its project. */
  async list(user: User, taskId: string): Promise<Comment[]> {
    await this.tasksService.load(user, taskId);
    return this.db.select().from(comments).where(eq(comments.taskId, taskId)).orderBy(asc(comments.createdAt)).limit(200);
  }

  /** Any member comments on a task. */
  async create(user: User, taskId: string, { body }: CommentDto): Promise<Comment> {
    const { task } = await this.tasksService.load(user, taskId);
    const [comment] = await this.db.insert(comments).values({ taskId, authorId: user.id, body }).returning();
    this.emit({ type: 'comment.created', projectId: task.projectId, data: comment });
    return comment;
  }

  /** Only the author edits a comment. */
  async update(user: User, id: string, { body }: CommentDto): Promise<Comment> {
    const [row] = await this.db
      .select({ comment: comments, projectId: tasks.projectId, membership: projectMembers })
      .from(comments)
      .innerJoin(tasks, eq(tasks.id, comments.taskId))
      .leftJoin(projectMembers, and(eq(projectMembers.projectId, tasks.projectId), eq(projectMembers.userId, user.id)))
      .where(eq(comments.id, id));
    if (!row) {
      throw new NotFoundException('Comment not found');
    }
    await this.memberships.check(user, row.membership, 'Comment not found');
    await this.authorizationService.authorize(CommentPolicy, 'edit', user, row.comment);
    const [updated] = await this.db
      .update(comments)
      .set({ body, updatedAt: new Date() })
      .where(and(eq(comments.id, id), eq(comments.authorId, user.id)))
      .returning();
    if (!updated) {
      throw new NotFoundException('Comment not found');
    }
    this.emit({ type: 'comment.updated', projectId: row.projectId, data: updated });
    return updated;
  }

  private emit(activity: ProjectActivity) {
    this.eventEmitter.emit(activity.type, activity);
  }
}
```

Urutan pemeriksaan di `update()` menentukan kode statusnya: orang di luar proyek mendapatkan 404, seperti pada setiap record milik proyek, dan anggota yang bukan penulisnya mendapatkan 403. Penulis juga disertakan dalam klausa `WHERE` pada `UPDATE`, sehingga statement tersebut tidak dapat mengubah komentar orang lain apa pun yang terjadi sebelumnya.

```typescript
@@filename(src/tasks/comments.controller)
import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import type { User } from '../users/user.js';
import { commentSchema, type CommentDto } from './tasks.schemas.js';
import { CommentsService } from './comments.service.js';

const uuid = { schema: z.uuid() };

@Can.Anyone()
@Controller()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Get('tasks/:taskId/comments')
  list(@CurrentUser() user: User, @Param('taskId', uuid) taskId: string) {
    return this.commentsService.list(user, taskId);
  }

  @Post('tasks/:taskId/comments')
  create(@CurrentUser() user: User, @Param('taskId', uuid) taskId: string, @Body({ schema: commentSchema }) dto: CommentDto) {
    return this.commentsService.create(user, taskId, dto);
  }

  @Patch('comments/:id')
  update(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body({ schema: commentSchema }) dto: CommentDto) {
    return this.commentsService.update(user, id, dto);
  }
}
```

`TasksModule` mendaftarkan tugas, komentar, policy-nya, serta job pengingat pada bagian selanjutnya:

```typescript
@@filename(src/tasks/tasks.module)
import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { CommentPolicy } from './comment.policy.js';
import { CommentsController } from './comments.controller.js';
import { CommentsService } from './comments.service.js';
import { RemindersJob } from './reminders.job.js';
import { TaskPolicy } from './task.policy.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';

@Module({
  imports: [ProjectsModule],
  controllers: [TasksController, CommentsController],
  providers: [TasksService, CommentsService, TaskPolicy, CommentPolicy, RemindersJob],
})
export class TasksModule {}
```

#### Melakukan stream perubahan dengan server-sent events

Papan yang tidak memperbarui dirinya sendiri hanya menampilkan perubahan saat dimuat ulang. [Server-Sent Events](/http/server-sent-events) mendorong perubahan tersebut: browser mempertahankan satu HTTP response tetap terbuka, dan server menulis event ke dalamnya untuk setiap perubahan. Service sudah memancarkan event untuk setiap perubahan melalui `EventEmitter2`; stream mendengarkannya.

Sebuah event menyebutkan apa yang berubah, di proyek mana, dan membawa record seperti yang dikembalikan oleh basis data:

```typescript
@@filename(src/activity/project-activity)
import type { Comment, Task } from '../database/schema.js';

/** Something that changed in a project, emitted after the change was written. */
export type ProjectActivity =
  | { type: 'task.created' | 'task.updated'; projectId: string; data: Task }
  | { type: 'comment.created' | 'comment.updated'; projectId: string; data: Comment };
```

Service aktivitas mendengarkan event tersebut, dan hanya meneruskan event milik proyeknya sendiri ke stream masing-masing proyek:

```typescript
@@filename(src/activity/activity.service)
import { Injectable, type MessageEvent } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { filter, interval, map, merge, of, Subject, type Observable } from 'rxjs';
import type { ProjectActivity } from './project-activity.js';

@Injectable()
export class ActivityService {
  // One listener for the whole application; each stream filters it.
  private readonly activity$ = new Subject<ProjectActivity>();

  @OnEvent('task.*')
  onTask(activity: ProjectActivity) {
    this.activity$.next(activity);
  }

  @OnEvent('comment.*')
  onComment(activity: ProjectActivity) {
    this.activity$.next(activity);
  }

  /** The project's activity as server-sent events. */
  stream(projectId: string): Observable<MessageEvent> {
    return merge(
      // Tells the client the stream is open: changes from here on reach it.
      of({ comment: 'connected' }),
      this.activity$.pipe(
        filter((activity) => activity.projectId === projectId),
        map(({ type, data }) => ({ type, data })),
      ),
      // Proxies close connections that stay silent; a comment every 20 seconds keeps it open.
      interval(20_000).pipe(map(() => ({ comment: 'keep-alive' }))),
    );
  }
}
```

- **Hanya ada satu listener untuk seluruh aplikasi.** `@OnEvent()` mendaftarkan `onTask()` dan `onComment()` sekali saja saat startup, dan keduanya mendorong setiap event ke dalam sebuah `Subject`; setiap stream yang terbuka berlangganan padanya dan menyimpan event milik proyeknya sendiri. Menambahkan listener ke emitter untuk setiap koneksi akan melampaui `maxListeners`, yang secara default bernilai sepuluh, saat tab browser kesebelas dibuka, dan EventEmitter2 akan memberi peringatan mengenai kebocoran memori.
- **`type` menjadi nama event**, sehingga browser mendengarkan dengan `addEventListener('task.updated', ...)`, dan `data` dikirim sebagai JSON (lihat [Penggunaan](/http/server-sent-events#penggunaan)).
- **Pesan pertama berupa komentar, `: connected`.** Pesan ini memberi tahu klien, serta pengujian di bagian akhir, bahwa stream telah berlangganan: perubahan sejak saat itu akan sampai kepadanya. Komentar diabaikan oleh `EventSource`.
- **Komentar setiap 20 detik menjaga koneksi tetap terbuka** melalui proxy yang menutup response yang diam. Ketika klien terputus, Nest berhenti berlangganan dari `Observable`, yang menghentikan interval dan langganan ke `Subject` ([Pemutusan koneksi klien](/http/server-sent-events#pemutusan-koneksi-klien)).

Stream ini hanya untuk anggota proyek. Tempat yang paling jelas untuk pemeriksaan tersebut adalah handler, seperti pada controller lainnya, tetapi route `@Sse()` mengirimkan header-nya segera setelah handler dipanggil: ketika handler async kemudian melempar `NotFoundException`, klien mendapatkan `200` dan sebuah stream yang satu-satunya event-nya adalah `event: error` dengan `data: Project not found`. Guard berjalan sebelum itu, sehingga exception-nya menjadi 404 yang sebenarnya:

```typescript
@@filename(src/activity/project-member.guard)
import { Injectable, NotFoundException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { z } from 'zod';
import { MembershipsService } from '../projects/memberships.service.js';
import type { User } from '../users/user.js';

/**
 * Checks that the user is a member of the route's project before the handler runs.
 * An `@Sse()` route sends its headers before an async handler settles, so a 404
 * thrown there would reach the client as an `error` event on a 200 stream.
 */
@Injectable()
export class ProjectMemberGuard implements CanActivate {
  constructor(private readonly memberships: MembershipsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context.switchToHttp().getRequest<{ user: User; params: { projectId: string } }>();
    // Guards run before pipes, so the id isn't validated yet.
    if (!z.uuid().safeParse(params.projectId).success) {
      throw new NotFoundException('Project not found');
    }
    await this.memberships.access(user, params.projectId);
    return true;
  }
}
```

Controller menempatkan guard tersebut di depan stream:

```typescript
@@filename(src/activity/activity.controller)
import { Controller, Param, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import type { Observable } from 'rxjs';
import { ActivityService } from './activity.service.js';
import { ProjectMemberGuard } from './project-member.guard.js';

@Can.Anyone()
@UseGuards(ProjectMemberGuard)
@Controller('projects/:projectId/events')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  // Only members get here: ProjectMemberGuard checked the project before the stream started.
  @Sse()
  stream(@Param('projectId') projectId: string): Observable<MessageEvent> {
    return this.activityService.stream(projectId);
  }
}
```

Module aktivitas mendaftarkan controller dan service, serta mengimpor module proyek untuk pemeriksaan keanggotaan pada guard:

```typescript
@@filename(src/activity/activity.module)
import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { ActivityController } from './activity.controller.js';
import { ActivityService } from './activity.service.js';

@Module({
  imports: [ProjectsModule],
  controllers: [ActivityController],
  providers: [ActivityService],
})
export class ActivityModule {}
```

`ProjectMemberGuard` berjalan setelah guard global, sehingga pengguna sudah masuk saat itu, dan menggunakan kembali `MembershipsService.access()`, sehingga stream serta bagian lain dari API memberikan response yang sama kepada non-anggota. Handler-nya sendiri hanya mengembalikan `Observable`.

> info **Petunjuk** `EventSource` milik browser tidak dapat mengirim header `Authorization`, dan API ini mengambil access token-nya dari header tersebut. Di browser, baca stream menggunakan `fetch()`, yang mengirim header tersebut dan mengembalikan body sebagai stream, seperti yang dilakukan pengujian di bagian akhir, atau gunakan library yang membungkusnya.

#### Mengingatkan assignee sebelum tugas jatuh tempo

Sekali setiap menit, sebuah job mengingatkan assignee dari setiap tugas terbuka yang jatuh tempo dalam waktu satu hari. [`@nestjs/schedule`](/application/task-scheduling) menjalankannya, dan dengan lebih dari satu instance API, job tersebut berjalan di setiap instance: [`@OnOneInstance()`](/application/task-scheduling#menjalankan-di-beberapa-instance) dari `@nestjs/locks` menjaganya agar hanya berjalan di satu instance. Instance-instance tersebut menyepakati mana yang menjalankannya melalui lock store yang mereka bagikan, dan package mendefinisikan kontrak store tersebut lalu menyerahkan implementasi store kepada aplikasi. Ambil `DrizzleLockStore` dari [Simpan lock di basis data Anda](/reliability/locks#simpan-lock-di-database-anda), versi Drizzle, dan simpan sebagai `src/database/drizzle-lock.store.ts`. Store ini bekerja pada tabel `locks` dan sequence dari schema di atas. Lakukan satu perubahan: aplikasi pada bab tersebut memiliki tipe `Database` sendiri dari `./drizzle.js`, jadi impor `NodePgDatabase` dari `drizzle-orm/node-postgres` sebagai gantinya, dan beri tipe parameter `db` pada constructor dengan tipe tersebut.

Setiap method pada store adalah satu statement kondisional, sehingga dari berapa pun instance yang berebut sebuah lock, tepat satu yang mendapatkannya; bab tersebut menjelaskan masing-masingnya. Store mendaftarkan dirinya sendiri dari constructor-nya, dan `AppModule` mencantumkannya sebagai provider. Saat startup, module lock mencatat store yang digunakannya:

```bash
LOG [LocksModule] LocksStorage: DrizzleLockStore
```

Job-nya:

```typescript
@@filename(src/tasks/reminders.job)
import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { OnOneInstance } from '@nestjs/locks';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { tasks, users } from '../database/schema.js';

@Injectable()
export class RemindersJob {
  private readonly logger = new Logger(RemindersJob.name);

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Reminds assignees of open tasks due within a day, once per task. Returns how many it sent. */
  @Cron(CronExpression.EVERY_MINUTE, { name: 'task-reminders' })
  @OnOneInstance({ key: 'tasks:due-reminders' })
  async sendReminders(): Promise<number> {
    // Claims the tasks in the statement that finds them: of two runs at once, each task goes to one.
    const due = await this.db
      .update(tasks)
      .set({ remindedAt: new Date() })
      .from(users)
      .where(
        and(
          eq(users.id, tasks.assigneeId),
          isNull(tasks.remindedAt),
          ne(tasks.status, 'done'),
          lte(tasks.dueAt, sql`now() + interval '1 day'`),
        ),
      )
      .returning({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, email: users.email });
    for (const task of due) {
      // Send the email here, for example with @nestjs/mail.
      this.logger.log(`Reminder to ${task.email}: "${task.title}" is due ${task.dueAt?.toISOString()}`);
    }
    return due.length;
  }
}
```

- **Job mengklaim tugas di dalam statement yang menemukannya.** `UPDATE ... SET reminded_at = now() WHERE reminded_at IS NULL ... RETURNING` memilih sekaligus menandai tugas yang jatuh tempo, sehingga dari dua eksekusi yang tumpang tindih, setiap tugas hanya dikembalikan ke salah satunya. `SELECT` yang diikuti `UPDATE` akan menyerahkan tugas yang sama kepada keduanya, dan pengujian di bagian akhir menunjukkannya: tiga eksekusi yang tumpang tindih dari versi tersebut mengirim tiga pengingat untuk satu tugas.
- **`@OnOneInstance()` menjaga pemindaian tetap di satu instance.** Instance pertama yang scheduler-nya memicu job akan mengambil lease-nya, dan yang lain melewati tick mereka. Ketika instance tersebut berhenti, instance lain mengambil alih job pada tick berikutnya (lihat [Jalankan setiap job di satu instance](/reliability/locks#jalankan-setiap-job-pada-satu-instance)). Klaim tersebut sudah membuat duplikat tidak mungkin terjadi dengan sendirinya; lease menghemat beban kerja instance lain, serta menjaga eksekusi dan log job berada di satu tempat.
- **Pengingat diklaim sebelum dikirim.** Jika pengiriman gagal, pengingat tersebut hilang alih-alih terkirim dua kali. Untuk email, kirimlah dengan [`@nestjs/mail`](/application/mail), dari sebuah [queue](/application/queues) yang melakukan percobaan ulang.
- **Tick yang terlewat akan terkejar dengan sendirinya.** Job mengambil semua tugas yang jatuh tempo, bukan tugas "satu menit terakhir", sehingga tick yang tidak berjalan akan tercakup oleh tick berikutnya.

[Langkah terakhir Coba sendiri](/tutorials/project-management-api#coba-sendiri) menampilkan pengingat yang terkirim.

#### Coba sendiri

Jalankan aplikasi:

```bash
$ npm run start:dev
```

Daftarkan Ada, Bob, dan Eve, seperti pada tutorial JWT, dan simpan access token mereka di dalam variabel (token dan body yang panjang disingkat di sini dan di bawahnya):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ BOB="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ EVE="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

Ada membuat sebuah proyek, dan menjadi admin-nya. Eve, yang tidak berada di dalamnya, mendapatkan 404. Ada menambahkan Bob, yang dapat melihat para anggota tetapi tidak dapat menambahkan siapa pun sendiri:

```bash
$ curl localhost:3000/projects -H "$ADA" --json '{"name":"Website relaunch"}'
{"id":"b1dddeba-0a00-4997-9ed4-eec8e255e2fa","name":"Website relaunch","createdAt":"2026-11-19T22:15:10.624Z","role":"admin"}
$ PROJECT=b1dddeba-0a00-4997-9ed4-eec8e255e2fa
$ curl -i localhost:3000/projects/$PROJECT/tasks -H "$EVE"
HTTP/1.1 404 Not Found
{"message":"Project not found","error":"Not Found","statusCode":404}
$ curl localhost:3000/projects/$PROJECT/members -H "$ADA" --json '{"email":"bob@example.com"}'
{"userId":"c1ffc2db-5cf3-4835-b05a-1e0daf80903b","email":"bob@example.com","role":"member"}
$ curl -i localhost:3000/projects/$PROJECT/members -H "$BOB" --json '{"email":"eve@example.com"}'
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}
$ curl localhost:3000/projects/$PROJECT/members -H "$BOB"
[{"userId":"8290d579-c516-4f78-9688-7bae25ba082c","email":"ada@example.com","role":"admin"},{"userId":"c1ffc2db-5cf3-4835-b05a-1e0daf80903b","email":"bob@example.com","role":"member"}]
```

Tugas tidak dapat ditugaskan kepada Eve, yang bukan anggota. Ada menugaskannya kepada Bob sebagai gantinya, dan Bob menambahkan tugasnya sendiri:

```bash
$ curl localhost:3000/projects/$PROJECT/tasks -H "$ADA" --json '{"title":"Write the launch post","assigneeId":"8e73d73c-58e6-419a-a717-c77d845a6b9c"}'
{"message":"The assignee is not a member of this project","error":"Bad Request","statusCode":400}
$ curl localhost:3000/projects/$PROJECT/tasks -H "$ADA" --json '{"title":"Write the launch post","assigneeId":"c1ffc2db-5cf3-4835-b05a-1e0daf80903b","dueAt":"2026-12-01T17:00:00+01:00"}'
{"id":"b9690f26-f034-4985-b635-2bd112d5b132","projectId":"b1dddeba-...","title":"Write the launch post","description":"","status":"todo","assigneeId":"c1ffc2db-...","dueAt":"2026-12-01T16:00:00.000Z","remindedAt":null,"createdAt":"2026-11-19T22:15:10.951Z","updatedAt":"2026-11-19T22:15:10.951Z"}
$ curl localhost:3000/projects/$PROJECT/tasks -H "$BOB" --json '{"title":"Fix the footer links"}'
{"id":"a77318f3-3f27-4bb0-bc4b-fe8c0c12057b",...,"title":"Fix the footer links","description":"","status":"todo","assigneeId":null,...}
```

Bob membuat tugas kedua, tetapi tidak ada yang ditugaskan kepadanya dan Bob bukan admin, sehingga ia tidak dapat mengubahnya. Dan status bukan field pada pembaruan tersebut:

```bash
$ curl -i -X PATCH localhost:3000/tasks/a77318f3-3f27-4bb0-bc4b-fe8c0c12057b -H "$BOB" --json '{"title":"Fix footer links"}'
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}
$ curl -X PATCH localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132 -H "$BOB" --json '{"status":"done"}'
{"message":["Unrecognized key: \"status\""],"error":"Bad Request","statusCode":400}
```

Bob memulai tugasnya. Ada, yang papannya masih menampilkan tugas tersebut di `todo`, mencoba menutupnya dari sana, dan diminta untuk memeriksa kembali:

```bash
$ curl -X POST localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132/status -H "$BOB" --json '{"from":"todo","to":"in_progress"}'
{"id":"b9690f26-f034-4985-b635-2bd112d5b132",...,"status":"in_progress",...,"updatedAt":"2026-11-19T22:15:11.149Z"}
$ curl -X POST localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132/status -H "$ADA" --json '{"from":"todo","to":"done"}'
{"message":"Task is no longer todo","error":"Conflict","statusCode":409}
```

Daftar, difilter, lalu satu halaman demi satu halaman:

```bash
$ curl "localhost:3000/projects/$PROJECT/tasks?status=in_progress&assigneeId=c1ffc2db-5cf3-4835-b05a-1e0daf80903b" -H "$ADA"
{"items":[{"id":"b9690f26-f034-4985-b635-2bd112d5b132",...,"title":"Write the launch post",...,"status":"in_progress",...}],"nextCursor":null}
$ curl "localhost:3000/projects/$PROJECT/tasks?limit=1" -H "$ADA"
{"items":[{"id":"a77318f3-3f27-4bb0-bc4b-fe8c0c12057b",...,"title":"Fix the footer links",...}],"nextCursor":"WyIyMDI2LTExLTE5VDIyOjE1OjExLjAzOVoiLCJhNzczMThmMy0zZjI3LTRiYjAtYmM0Yi1mZThjMGMxMjA1N2IiXQ"}
$ curl "localhost:3000/projects/$PROJECT/tasks?limit=1&after=WyIyMDI2LTExLTE5VDIyOjE1OjExLjAzOVoiLCJhNzczMThmMy0zZjI3LTRiYjAtYmM0Yi1mZThjMGMxMjA1N2IiXQ" -H "$ADA"
{"items":[{"id":"b9690f26-f034-4985-b635-2bd112d5b132",...,"title":"Write the launch post",...}],"nextCursor":null}
$ curl "localhost:3000/projects/$PROJECT/tasks?dueBefore=2026-12-24&after=abc" -H "$ADA"
{"message":["dueBefore: Invalid ISO datetime","after: Invalid cursor"],"error":"Bad Request","statusCode":400}
```

Bob berkomentar. Ada adalah admin, dan tetap tidak dapat mengedit komentarnya:

```bash
$ curl localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132/comments -H "$BOB" --json '{"body":"First draft is in the doc."}'
{"id":"022d3d18-54e4-41ec-936e-8ab377731af8","taskId":"b9690f26-...","authorId":"c1ffc2db-...","body":"First draft is in the doc.","createdAt":"2026-11-19T22:15:11.352Z","updatedAt":"2026-11-19T22:15:11.352Z"}
$ curl -X PATCH localhost:3000/comments/022d3d18-54e4-41ec-936e-8ab377731af8 -H "$ADA" --json '{"body":"Rewritten"}'
{"message":"Forbidden","statusCode":403}
```

Stream membalas Eve dengan 404 biasa, dan request tanpa token dengan 401, sebelum stream apa pun dimulai. Ada membukanya (`-N` menonaktifkan buffering curl), dan di terminal lain Bob menutup tugasnya serta mengomentarinya:

```bash
$ curl -i localhost:3000/projects/$PROJECT/events -H "$EVE"
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
{"message":"Project not found","error":"Not Found","statusCode":404}
$ curl -N localhost:3000/projects/$PROJECT/events -H "$ADA"
: connected

event: task.updated
id: 1
data: {"id":"b9690f26-f034-4985-b635-2bd112d5b132",...,"status":"done",...,"updatedAt":"2026-11-19T22:15:12.507Z"}

event: comment.created
id: 2
data: {"id":"8970ada9-2ce4-4a7f-9144-e12069fbd9a0","taskId":"b9690f26-...","authorId":"c1ffc2db-...","body":"Published.",...}
```

Setiap anggota membaca komentar tugas, diurutkan dari yang terlama, dan Eve mendapatkan 404 untuk komentar tersebut:

```bash
$ curl localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132/comments -H "$BOB"
[{"id":"022d3d18-54e4-41ec-936e-8ab377731af8",...,"body":"First draft is in the doc.",...},{"id":"8970ada9-2ce4-4a7f-9144-e12069fbd9a0",...,"body":"Published.",...}]
$ curl -i localhost:3000/tasks/b9690f26-f034-4985-b635-2bd112d5b132/comments -H "$EVE"
HTTP/1.1 404 Not Found
{"message":"Task not found","error":"Not Found","statusCode":404}
```

Terakhir, sebuah tugas yang jatuh tempo dalam waktu satu hari. Pada tick pertama setelah startup, instance mengambil lease job tersebut, dan pada tick pertama setelah tugas dibuat, job mengingatkan Bob, satu kali:

```bash
$ curl localhost:3000/projects/$PROJECT/tasks -H "$ADA" --json '{"title":"Send the newsletter","assigneeId":"c1ffc2db-5cf3-4835-b05a-1e0daf80903b","dueAt":"2026-11-20T01:00:00Z"}'
{"id":"e0b29e6d-cc14-4251-a64e-61fbe530e072",...,"title":"Send the newsletter",...,"dueAt":"2026-11-20T01:00:00.000Z","remindedAt":null,...}
```

Log menampilkan lease yang diambil, dan pengingatnya:

```bash
LOG [Locks] RemindersJob.sendReminders runs on this instance (lease "tasks:due-reminders:owner", fencing token 1)
LOG [RemindersJob] Reminder to bob@example.com: "Send the newsletter" is due 2026-11-20T01:00:00.000Z
```

#### Uji

Seperti pada tutorial e-commerce, jaminan yang penting di sini berkaitan dengan konkurensi, dan basis data dalam proses (*in-process*) seperti PGlite hanya memiliki satu koneksi, sehingga request tidak pernah benar-benar saling berpacu (*race*). Oleh karena itu, pengujian dijalankan terhadap server PostgreSQL sungguhan melalui *connection pool*. Pengujian stream membaca response HTTP sungguhan, sehingga aplikasi berjalan pada port bebas, sedangkan pengujian lainnya mengirim request dengan `app.inject()`:

```typescript
@@filename(test/projects.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { onTestFinished } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { tasks } from '../src/database/schema.js';
import { RemindersJob } from '../src/tasks/reminders.job.js';

// A real PostgreSQL with a pool, so concurrent requests really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Project management API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  let app: NestNodeApplication;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, projects, refresh_tokens, locks CASCADE`);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    // The stream test reads a real response, so the application listens.
    await app.listen(0, '127.0.0.1');
    // The test runs the reminder job itself.
    app.get(SchedulerRegistry).getCronJob('task-reminders').stop();
  });

  afterAll(() => app.close()); // closes the pool too

  let clients = 0;

  /** Signs a user up. Each user has an address of their own: requests are rate-limited per IP address. */
  async function signUp(name: string) {
    const remoteAddress = `10.0.0.${++clients}`;
    const payload = { email: `${name}@example.com`, password: 'correct horse battery' };
    const res = await app.inject({ method: 'POST', url: '/auth/sign-up', payload, remoteAddress });
    const headers = { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
    const me = await app.inject({ method: 'GET', url: '/me', headers, remoteAddress });
    return { id: me.json<{ id: string }>().id, headers, remoteAddress };
  }
  type Client = Awaited<ReturnType<typeof signUp>>;

  const call = ({ headers, remoteAddress }: Client, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers, remoteAddress, payload });

  /** A project of `admin`'s, with `members` added. */
  async function createProject(admin: Client, ...members: string[]) {
    const { id } = (await call(admin, 'POST', '/projects', { name: 'Website relaunch' })).json<{ id: string }>();
    for (const name of members) {
      await call(admin, 'POST', `/projects/${id}/members`, { email: `${name}@example.com` });
    }
    return id;
  }

  async function createTask(client: Client, projectId: string, payload: object = {}) {
    const res = await call(client, 'POST', `/projects/${projectId}/tasks`, { title: 'Write the launch post', ...payload });
    return res.json<{ id: string }>().id;
  }

  let ada: Client, bob: Client, carol: Client, eve: Client;
  beforeAll(async () => {
    [ada, bob, carol, eve] = await Promise.all(['ada', 'bob', 'carol', 'eve'].map(signUp));
  });

  it('checks every request against the project, the task or the comment', async () => {
    const projectId = await createProject(ada, 'bob', 'carol');
    const taskId = await createTask(ada, projectId, { assigneeId: bob.id });
    const rename = (client: Client) => call(client, 'PATCH', `/tasks/${taskId}`, { title: 'Write the launch post, v2' });

    expect((await call(eve, 'GET', `/projects/${projectId}/tasks`)).statusCode).toBe(404); // not a member
    expect((await call(bob, 'POST', `/projects/${projectId}/members`, { email: 'eve@example.com' })).statusCode).toBe(403);
    expect((await rename(eve)).statusCode).toBe(404);
    expect((await rename(carol)).statusCode).toBe(403); // a member, but not the assignee
    expect((await rename(bob)).statusCode).toBe(200);
    expect((await rename(ada)).statusCode).toBe(200); // an admin
    expect((await call(ada, 'PATCH', `/tasks/${taskId}`, { assigneeId: eve.id })).statusCode).toBe(400);

    const comment = await call(carol, 'POST', `/tasks/${taskId}/comments`, { body: 'Looks good' });
    const commentUrl = `/comments/${comment.json<{ id: string }>().id}`;
    expect((await call(bob, 'GET', `/tasks/${taskId}/comments`)).json()).toHaveLength(1);
    expect((await call(eve, 'GET', `/tasks/${taskId}/comments`)).statusCode).toBe(404);
    expect((await call(ada, 'PATCH', commentUrl, { body: 'Edited by an admin' })).statusCode).toBe(403);
    expect((await call(carol, 'PATCH', commentUrl, { body: 'Looks great' })).statusCode).toBe(200);
  });

  it('moves a task once when ten moves from the same status race', async () => {
    const projectId = await createProject(ada, 'bob');
    const taskId = await createTask(ada, projectId, { assigneeId: bob.id });

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        call(i % 2 ? ada : bob, 'POST', `/tasks/${taskId}/status`, { from: 'todo', to: i % 2 ? 'in_progress' : 'done' }),
      ),
    );

    expect(results.map((res) => res.statusCode).sort()).toEqual([200, ...Array(9).fill(409)]);
  });

  it('pages through tasks created at the same instant without gaps or repeats', async () => {
    const projectId = await createProject(ada);
    // One statement: all five rows get the same created_at.
    await db.insert(tasks).values(Array.from({ length: 5 }, (_, i) => ({ projectId, title: `Task ${i}`, description: '' })));

    const seen: string[] = [];
    let after = '';
    do {
      const res = await call(ada, 'GET', `/projects/${projectId}/tasks?limit=2${after && `&after=${after}`}`);
      const page = res.json<{ items: { id: string }[]; nextCursor: string | null }>();
      seen.push(...page.items.map((task) => task.id));
      after = page.nextCursor ?? '';
    } while (after);

    expect(new Set(seen).size).toBe(5);
    expect(seen).toHaveLength(5);
  });

  it("streams a project's changes to its members, and nobody else's", async () => {
    const [projectA, projectB] = [await createProject(ada, 'bob'), await createProject(ada)];
    const [taskA, taskB] = [await createTask(ada, projectA), await createTask(ada, projectB)];

    expect((await fetch(`${await app.getUrl()}/projects/${projectA}/events`, { headers: eve.headers })).status).toBe(404);

    const stream = await openStream(bob, projectA);
    await stream.readUntil(': connected');
    // A change in a project Bob isn't in, then one in his.
    await call(ada, 'PATCH', `/tasks/${taskB}`, { title: 'Not for Bob' });
    await call(ada, 'PATCH', `/tasks/${taskA}`, { title: 'For Bob' });

    const received = await stream.readUntil(`"id":"${taskA}"`);
    expect(received).toContain('event: task.updated');
    expect(received).not.toContain(taskB);
  });

  it('reminds each assignee once, however many runs overlap', async () => {
    const job = app.get(RemindersJob);
    await job.sendReminders(); // takes the job's lease: from here on, every call on this instance runs
    const projectId = await createProject(ada, 'bob');
    const dueAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await createTask(ada, projectId, { assigneeId: bob.id, dueAt });
    const doneTask = await createTask(ada, projectId, { assigneeId: bob.id, dueAt });
    await call(bob, 'POST', `/tasks/${doneTask}/status`, { from: 'todo', to: 'done' });

    const sent = await Promise.all([1, 2, 3].map(() => job.sendReminders()));

    expect(sent.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(await job.sendReminders()).toBe(0);
  });

  /** Opens a project's event stream as `client`. */
  async function openStream(client: Client, projectId: string) {
    const controller = new AbortController();
    // Closed when the test ends, pass or fail: an open response would keep app.close() waiting.
    onTestFinished(() => controller.abort());
    const url = `${await app.getUrl()}/projects/${projectId}/events`;
    const res = await fetch(url, { headers: client.headers, signal: controller.signal });
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let received = '';
    return {
      /** Reads until `text` has arrived, and returns everything received. */
      async readUntil(text: string) {
        while (!received.includes(text)) {
          const { value, done } = await reader.read();
          if (done) {
            throw new Error('The stream ended');
          }
          received += value;
        }
        return received;
      },
    };
  }
});
```

- **Setiap pengguna mengirim request dari alamatnya sendiri**, seperti di produksi: pendaftaran dibatasi hingga 10 kali per jam per alamat IP, dan setiap route hingga 100 kali per menit.
- **Cron dihentikan** melalui `SchedulerRegistry` (lihat [Pekerjaan cron dinamis](/application/task-scheduling#cron-job-dinamis)), sehingga pengujian dapat memanggil pekerjaan sesuai pilihan, dan detak (*tick*) pada pergantian menit tidak dapat mengambil tugas pengujian terlebih dahulu. Pemanggilan pertama mengambil *lease* pekerjaan tersebut; setelah itu, setiap pemanggilan pada instance ini ikut berjalan, sehingga ketiga pemanggilan benar-benar tumpang tindih.
- **Stream ditutup saat pengujiannya berakhir**, baik berhasil maupun gagal: response yang masih terbuka akan membuat `app.close()` terus menunggunya.

Buat basis data untuk pengujian karena pengujian akan mengosongkan tabel (*truncate*), lalu jalankan bersama pengujian penyimpanan refresh-token dari tutorial JWT, satu berkas demi satu berkas:

```bash
$ docker exec projects-db psql -U postgres -c "CREATE DATABASE projects_test"
$ TEST_DATABASE_URL=postgres://postgres:projects@localhost:5432/projects_test npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  10 passed (10)
```

Ganti kondisi status di `move()` dengan pemeriksaan status yang dibaca oleh `load()`, maka "moves a task once" akan gagal: tiga dari sepuluh pemindahan berhasil pada percobaan yang diuji. Simpan `created_at` dengan presisi bawaan PostgreSQL, maka pengujian paginasi hanya akan melihat dua dari lima tugas.

#### Daftar periksa produksi

Semua yang ada di [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT tetap berlaku. Khusus untuk API ini:

- **Sebarkan event antar instance.** `EventEmitter2` bersifat *in-process*: dengan dua instance, perubahan yang disimpan di satu instance hanya mencapai stream yang terbuka pada instance tersebut. Tempatkan saluran bersama di antara service dan stream, seperti `LISTEN`/`NOTIFY` milik PostgreSQL atau Redis pub/sub, dan pertahankan `Subject` per instance.
- **Minta klien memuat ulang setelah tersambung kembali.** Event dikirim sekali ke stream yang terbuka pada saat itu dan tidak disimpan, sehingga klien yang terputus selama satu menit akan melewatkan menit tersebut. `EventSource` tersambung kembali secara otomatis; saat tersambung kembali, klien mengambil daftar tugas lagi.
- **Periksa proxy di depan stream.** Nest mengirim `X-Accel-Buffering: no` dan komentar *keep-alive* setiap 20 detik menjaga koneksi diam tetap terbuka, tetapi *load balancer* dengan batas waktu diam yang lebih singkat, atau yang menyangga (*buffer*) response, tetap dapat memutus atau menunda stream. Setiap stream yang terbuka juga merupakan satu koneksi terbuka: sesuaikan batas koneksi proxy dan server untuk satu koneksi per tab peramban yang terbuka.
- **Atur `NODE_ENV` ke `production`**, seperti yang dijelaskan dalam daftar periksa tutorial JWT. Dengan demikian, `LocksModule` akan menolak berjalan tanpa penyimpanan *lock* yang terdaftar, sama seperti module autentikasi tanpa penyimpanan *refresh-token*-nya, alih-alih menjalankan setiap pekerjaan di setiap instance.
- **Jalankan rangkaian kontrak penyimpanan *lock* di CI.** `lockStoreContract()` dari `@nestjs/locks/testing` memeriksa setiap aturan dalam [kontrak penyimpanan](/reliability/locks#kontrak-store), termasuk *race* dengan `concurrent: true`, terhadap versi PostgreSQL yang Anda jalankan.
- **Hapus anggota dengan hati-hati.** Foreign key *assignee* menolak menghapus keanggotaan selama anggota tersebut masih memiliki tugas yang ditugaskan. Lepaskan penugasannya dalam transaksi yang sama dengan penghapusan, dan tutup stream terbuka milik anggota tersebut yang memeriksa keanggotaan hanya sekali saat dibuka.
- **Berikan pasangan kunci Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian melaporkan latensi setiap route, nilai rata-rata, dan p95-nya, sehingga kombinasi filter yang melewatkan indeksnya terlihat sebagai `GET /projects/:projectId/tasks` yang lambat. Ia juga melaporkan eksekusi cron sebagai *job* beserta durasi dan hasilnya, dan peringatan senyap (*job silence alert*) berbunyi saat pekerjaan pengingat berhenti melapor—sesuatu yang tidak pernah diberitahukan sendiri oleh penjadwal yang *crash* (lihat [Mengetahui pekerjaan cron benar-benar berjalan](/application/task-scheduling#mengetahui-bahwa-cron-job-benar-benar-berjalan)).

#### Langkah selanjutnya

- Undang orang yang belum memiliki akun melalui email: [Mail](/application/mail), dengan token sekali pakai.
- Kirim pengingat melalui email dengan percobaan ulang: [Mail](/application/mail) dan [Queues](/application/queues).
- Izinkan pengguna mengurutkan ulang tugas di dalam kolom, atau memindahkannya antar proyek; keduanya merupakan pembaruan bersyarat seperti `move()`.
- Lihat route dan *job* mana yang lambat di produksi, request demi request: [Observability](/observability/overview).
- Bangun backend e-commerce di atas fondasi yang sama: [Membangun backend e-commerce](/tutorials/ecommerce-backend).
