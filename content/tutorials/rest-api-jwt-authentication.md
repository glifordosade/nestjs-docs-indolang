### Membangun REST API dengan autentikasi JWT di Node.js

Bangun REST API yang siap produksi dengan autentikasi JWT di Node.js dan TypeScript menggunakan NestJS dan PostgreSQL, dari satu berkas hingga aplikasi yang siap di-deploy.

API ini menyimpan catatan pribadi. Pengguna mendaftar dengan email dan kata sandi, mendapatkan access token JWT berumur pendek dan refresh token yang berotasi, serta hanya dapat membaca dan menulis catatan mereka sendiri. Setiap blok penyusun memiliki bab tersendiri dalam dokumentasi ini; tutorial ini menggabungkannya sesuai urutan yang dibutuhkan proyek nyata, dan menautkan ke bab terkait kapan pun Anda menginginkan detailnya.

Pada akhirnya, API ini akan:

- Memvalidasi setiap body request, query string, dan parameter route dengan schema [Zod](https://zod.dev/), yang juga memberikan tipe pada handler.
- Memasukkan pengguna dengan [`@nestjs/authentication`](/security/authentication): kata sandi yang di-hash dengan scrypt, access token HS256, dan refresh token yang berotasi pada setiap penggunaan serta mencabut seluruh keluarganya ketika salah satunya digunakan kembali.
- Menyimpan pengguna, catatan, dan refresh token di PostgreSQL, melalui [Drizzle](/data/drizzle).
- Menolak untuk berjalan ketika konfigurasinya hilang atau tidak sesuai format.
- Membatasi seberapa cepat siapa pun dapat menebak kata sandi.
- Mengirim header keamanan pada setiap response, dan hanya menerima request browser dari origin yang Anda daftarkan.
- Mendeskripsikan dirinya sendiri dalam dokumen OpenAPI, dengan Swagger UI.
- Menjawab pemeriksaan liveness dan readiness, serta melakukan shutdown dengan rapi pada `SIGTERM`.
- Menulis log-nya sebagai JSON di produksi, dengan kata sandi dan token yang disamarkan.
- Menjalankan pengujian end-to-end tanpa server basis data.

Berikut adalah endpoint-endpointnya, beserta bagian yang menambahkan masing-masing:

| Endpoint | Bagian |
| --- | --- |
| `GET /notes`, `GET /notes/:id`, `POST /notes`, `PATCH /notes/:id`, `DELETE /notes/:id` | [Mulai dengan satu berkas](/tutorials/rest-api-jwt-authentication#mulai-dengan-satu-berkas) |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me` | [Memasukkan pengguna dengan JWT](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt) |
| `GET /docs` | [Mendeskripsikan API dengan OpenAPI](/tutorials/rest-api-jwt-authentication#mendeskripsikan-api-dengan-openapi) |
| `GET /health/live`, `GET /health/ready` | [Menambahkan pemeriksaan kesehatan](/tutorials/rest-api-jwt-authentication#tambahkan-health-check) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-rest-api-jwt-authentication](https://github.com/nestjs/example-rest-api-jwt-authentication), lengkap dengan pengujian dan alur kerja CI-nya.

Anda memerlukan Node.js 22 atau yang lebih baru, serta server PostgreSQL mulai dari bagian kedua dan seterusnya.

#### Mulai dengan satu berkas

Buat proyek dengan [Nest CLI](/cli/overview). `--minimal` menghasilkan aplikasi yang kodenya hanya satu berkas, `src/main.ts` (lihat [Proyek satu berkas](/cli/usages#proyek-satu-file)). Perintah ini juga memasang [NestJS Observe SDK](/observability/sdk), `@nestjs/observe`, dan menghubungkannya ke berkas tersebut; berkas-berkas milik aplikasi tetap mempertahankannya:

```bash
$ npm i -g @nestjs/cli
$ nest new notes-api --minimal
$ cd notes-api
```

Pasang [adapter Node](/http/performance#node-adapter), yang menjalankan Nest langsung di atas `node:http` dan merupakan yang tercepat dari ketiganya, serta Zod. Adapter Express yang dipasang CLI tidak lagi diperlukan:

```bash
$ npm i --save @nestjs/platform-node zod
$ npm uninstall @nestjs/platform-express @types/express
```

Ganti `src/main.ts` dengan versi pertama API. Untuk saat ini, catatan disimpan di dalam memori:

```typescript
@@filename(src/main)
import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { NodeAdapter } from '@nestjs/platform-node';
import { z } from 'zod';

const { ObserveModule, ObserveInstrument } = createObserveModule();

const title = z.string().trim().min(1).max(200);
const body = z.string().max(10_000);

const createNoteSchema = z.object({ title, body: body.default('') });
type CreateNoteDto = z.infer<typeof createNoteSchema>;

// Every field optional, none nullable: a null title is a 400.
const updateNoteSchema = z.object({ title, body }).partial();
type UpdateNoteDto = z.infer<typeof updateNoteSchema>;

interface Note {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
class NotesService {
  private readonly notes = new Map<string, Note>();

  findAll(): Note[] {
    return [...this.notes.values()];
  }

  findOne(id: string): Note {
    const note = this.notes.get(id);
    if (!note) {
      throw new NotFoundException();
    }
    return note;
  }

  create(dto: CreateNoteDto): Note {
    const now = new Date();
    const note: Note = { id: randomUUID(), ...dto, createdAt: now, updatedAt: now };
    this.notes.set(note.id, note);
    return note;
  }

  update(id: string, dto: UpdateNoteDto): Note {
    const note = this.findOne(id);
    Object.assign(note, dto, { updatedAt: new Date() });
    return note;
  }

  remove(id: string): void {
    if (!this.notes.delete(id)) {
      throw new NotFoundException();
    }
  }
}

const noteId = { schema: z.uuid() };

@Controller('notes')
class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  findAll() {
    return this.notesService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', noteId) id: string) {
    return this.notesService.findOne(id);
  }

  @Post()
  create(@Body({ schema: createNoteSchema }) dto: CreateNoteDto) {
    return this.notesService.create(dto);
  }

  @Patch(':id')
  update(@Param('id', noteId) id: string, @Body({ schema: updateNoteSchema }) dto: UpdateNoteDto) {
    return this.notesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', noteId) id: string) {
    this.notesService.remove(id);
  }
}

const app = await NestFactory.create(
  {
    imports: [
      ObserveModule.forRoot({
        // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
        appKey: process.env.OBSERVE_APP_KEY ?? '',
        appSecret: process.env.OBSERVE_APP_SECRET ?? '',
        serviceId: 'notes-api',
      }),
    ],
    controllers: [NotesController],
    providers: [NotesService],
  },
  new NodeAdapter(),
  { instrument: ObserveInstrument },
);
app.useGlobalPipes(new StandardSchemaValidationPipe());
await app.listen(process.env.PORT ?? 3000);
```

- Tidak ada class module: `NestFactory.create()` menerima metadata root module secara langsung (lihat [Root module dari metadata](/modules#root-module-dari-metadata)). Class tersebut akan kembali di bagian berikutnya, saat aplikasi memiliki module sendiri untuk diimpor. Dengan adapter, opsi aplikasi, termasuk `instrument` di antaranya, menjadi argumen ketiga.
- `StandardSchemaValidationPipe` memvalidasi setiap parameter yang mendeklarasikan `schema`, dengan Zod atau library [Standard Schema](https://standardschema.dev/) lainnya, dan meneruskan output schema ke handler, sehingga `body` secara default berupa string kosong dan `title` diterima dalam keadaan sudah di-trim. Tipe yang diinferensikan setiap schema menjadi tipe parameter, sehingga tidak ada class DTO yang perlu dijaga agar tetap sinkron. Lihat [Validasi berbasis schema](/application/validation#validasi-berbasis-schema).
- `updateNoteSchema` dibangun dari schema field yang sama, bukan dengan `createNoteSchema.partial()`. Zod tetap menerapkan nilai default di dalam `partial()`, sehingga `PATCH` yang hanya mengganti nama catatan akan mengatur ulang isinya ke string kosong.
- Field opsional tidak bersifat nullable. `PATCH` dengan judul `null` akan menghasilkan 400, alih-alih mencapai batasan `NOT NULL` basis data sebagai 500.

Jalankan aplikasi, dan coba dari terminal lain (`--json`, pada curl 7.82 atau yang lebih baru, mengirim `POST` dengan body JSON):

```bash
$ npm run start:dev
```

Buat sebuah catatan, lalu coba beberapa request yang gagal validasi:

```bash
$ curl localhost:3000/notes --json '{"title":"Buy milk"}'
{"id":"d90a31d3-2df2-447d-8d5e-c2b2e241a8eb","title":"Buy milk","body":"","createdAt":"2026-11-19T19:42:46.765Z","updatedAt":"2026-11-19T19:42:46.765Z"}
$ curl localhost:3000/notes --json '{"title":""}'
{"message":["title: Too small: expected string to have >=1 characters"],"error":"Bad Request","statusCode":400}
$ curl -X PATCH localhost:3000/notes/d90a31d3-2df2-447d-8d5e-c2b2e241a8eb --json '{"title":null}'
{"message":["title: Invalid input: expected string, received null"],"error":"Bad Request","statusCode":400}
$ curl localhost:3000/notes/not-a-uuid
{"message":["Invalid UUID"],"error":"Bad Request","statusCode":400}
```

#### Menyimpan catatan di PostgreSQL

Catatan akan hilang setiap kali aplikasi dimulai ulang. Pindahkan ke PostgreSQL melalui [`@nestjs/drizzle`](/data/drizzle), dan baca URL basis data dari lingkungan menggunakan [`@nestjs/config`](/application/configuration):

```bash
$ npm i --save @nestjs/config @nestjs/drizzle drizzle-orm@rc pg
$ npm i --save-dev drizzle-kit@rc @types/pg
```

Untuk basis data lokal, sebuah container sudah cukup:

```bash
$ docker run -d --name notes-db -e POSTGRES_PASSWORD=notes -e POSTGRES_DB=notes -p 5432:5432 postgres:17
```

Tambahkan URL-nya ke berkas `.env` di direktori root proyek. `ConfigModule` memuat berkas tersebut saat startup, dan `drizzle-kit` juga membacanya:

```bash
DATABASE_URL=postgres://postgres:notes@localhost:5432/notes
```

Berkas ini semakin panjang, jadi ini saat yang tepat untuk memberinya struktur. Setiap bagian dipindahkan ke berkasnya sendiri di bawah `src/`, dan root module kembali menjadi class karena sekarang mengimpor module lain:

<div class="file-tree">
  <div class="item">src</div>
  <div class="children">
    <div class="item">database</div>
    <div class="children">
      <div class="item">schema.ts</div>
    </div>
    <div class="item">notes</div>
    <div class="children">
      <div class="item">notes.controller.ts</div>
      <div class="item">notes.module.ts</div>
      <div class="item">notes.schemas.ts</div>
      <div class="item">notes.service.ts</div>
    </div>
    <div class="item">app.module.ts</div>
    <div class="item">config.ts</div>
    <div class="item">main.ts</div>
  </div>
</div>

Konfigurasinya juga berupa schema Zod. `ConfigModule` memvalidasi lingkungan terhadap schema tersebut saat startup, dan menyediakan nilai yang dikembalikan schema, sehingga `PORT` berupa angka:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
});

export type Env = z.infer<typeof envSchema>;
```

Tabelnya, dalam bahasa schema Drizzle:

```typescript
@@filename(src/database/schema)
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const notes = pgTable('notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export type Note = typeof notes.$inferSelect;
```

Schema dipindahkan ke berkasnya sendiri. Daftar sekarang menerima ukuran halaman dan offset, dengan batas maksimum, sehingga tidak ada request yang membaca seluruh tabel:

```typescript
@@filename(src/notes/notes.schemas)
import { z } from 'zod';

const title = z.string().trim().min(1).max(200);
const body = z.string().max(10_000);

export const createNoteSchema = z.object({ title, body: body.default('') });
export type CreateNoteDto = z.infer<typeof createNoteSchema>;

// Every field optional, none nullable: a null title is a 400.
// Not createNoteSchema.partial(): the default would reset `body` on every update.
export const updateNoteSchema = z.object({ title, body }).partial();
export type UpdateNoteDto = z.infer<typeof updateNoteSchema>;

export const listNotesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListNotesQuery = z.infer<typeof listNotesQuerySchema>;
```

Service menjalankan query ke basis data, yang di-inject oleh `@InjectDrizzle()`:

```typescript
@@filename(src/notes/notes.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { notes, type Note } from '../database/schema.js';
import type { CreateNoteDto, ListNotesQuery, UpdateNoteDto } from './notes.schemas.js';

@Injectable()
export class NotesService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll({ limit, offset }: ListNotesQuery): Promise<Note[]> {
    return this.db
      .select()
      .from(notes)
      .orderBy(desc(notes.createdAt), desc(notes.id))
      .limit(limit)
      .offset(offset);
  }

  async findOne(id: string): Promise<Note> {
    const [note] = await this.db.select().from(notes).where(eq(notes.id, id));
    return note ?? notFound();
  }

  async create(dto: CreateNoteDto): Promise<Note> {
    const [note] = await this.db.insert(notes).values(dto).returning();
    return note;
  }

  async update(id: string, dto: UpdateNoteDto): Promise<Note> {
    // One statement, no read before the write: a concurrent DELETE can't be undone.
    const [note] = await this.db
      .update(notes)
      .set({ ...dto, updatedAt: new Date() })
      .where(eq(notes.id, id))
      .returning();
    return note ?? notFound();
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db.delete(notes).where(eq(notes.id, id)).returning({ id: notes.id });
    if (deleted.length === 0) {
      notFound();
    }
  }
}

function notFound(): never {
  throw new NotFoundException('Note not found');
}
```

`update()` dan `remove()` mengetahui apakah catatan tersebut ada berdasarkan perubahan yang dilakukan oleh pernyataan tersebut. Service yang membaca baris terlebih dahulu lalu menyimpannya memiliki celah di antara keduanya, di mana request lain dapat menghapus catatan tersebut; penyimpanan kemudian akan menuliskannya kembali.

```typescript
@@filename(src/notes/notes.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  createNoteSchema,
  listNotesQuerySchema,
  updateNoteSchema,
  type CreateNoteDto,
  type ListNotesQuery,
  type UpdateNoteDto,
} from './notes.schemas.js';
import { NotesService } from './notes.service.js';

const noteId = { schema: z.uuid() };

@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  findAll(@Query({ schema: listNotesQuerySchema }) query: ListNotesQuery) {
    return this.notesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', noteId) id: string) {
    return this.notesService.findOne(id);
  }

  @Post()
  create(@Body({ schema: createNoteSchema }) dto: CreateNoteDto) {
    return this.notesService.create(dto);
  }

  @Patch(':id')
  update(@Param('id', noteId) id: string, @Body({ schema: updateNoteSchema }) dto: UpdateNoteDto) {
    return this.notesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', noteId) id: string) {
    return this.notesService.remove(id);
  }
}
```

Module catatan mendaftarkan controller dan service:

```typescript
@@filename(src/notes/notes.module)
import { Module } from '@nestjs/common';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';

@Module({
  controllers: [NotesController],
  providers: [NotesService],
})
export class NotesModule {}
```

Root module mendaftarkan konfigurasi, basis data, dan pipe validasi. `DrizzleModule.forRootAsync()` membaca URL dari `ConfigService`, membuka pool `pg`, dan menutupnya saat aplikasi melakukan shutdown:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { drizzle } from 'drizzle-orm/node-postgres';
import { envSchema, type Env } from './config.js';
import { NotesModule } from './notes/notes.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'notes-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    NotesModule,
  ],
  providers: [{ provide: APP_PIPE, useClass: StandardSchemaValidationPipe }],
})
export class AppModule {}
```

- **`ObserveModule` berada di urutan pertama** di dalam `imports`, seperti pada [panduan mulai cepat SDK](/observability/sdk#mulai-cepat): module melakukan shutdown dalam urutan terbalik, sehingga ia berhenti terakhir dan mengirimkan apa yang direkam module lain (lihat [Shutdown](/observability/sdk#shutdown)). `createObserveModule()` mengembalikannya bersama `ObserveInstrument`, yang diteruskan `main.ts` ke Nest.
- **Pasangan kunci masih kosong hingga Anda menautkan proyek.** Tanpanya, SDK tidak mengirim apa pun, dan menyampaikannya saat startup. `npx @nestjs/observe link` menulis `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` ke dalam `.env`, dan menambahkan `--env-file .env` ke script `start`, sehingga keduanya sudah ada di lingkungan sebelum `AppModule` diimpor, saat SDK membacanya: `ConfigModule` memuat berkas tersebut terlalu terlambat untuk itu (lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal)). Nilai kosong akan kembali ke lingkungan, seperti halnya placeholder yang ditulis oleh `nest new` (lihat [Membaca pasangan kunci dari lingkungan](/observability/sdk#membaca-pasangan-key-dari-environment)).

Pipe dipindahkan dari `main.ts` ke provider `APP_PIPE`. Pipe tersebut tetap berlaku untuk setiap route, dan sekarang menjadi bagian dari `AppModule`, sehingga pengujian end-to-end di akhir tutorial ini juga mendapatkannya tanpa mengulangi pengaturan `main.ts`. `main.ts` mengimpor `ObserveInstrument` dari root module, dan meneruskannya dalam opsi aplikasi:

```typescript
@@filename(src/main)
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './config.js';

const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
});
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
await app.listen(config.get('PORT', { infer: true }));
```

`enableShutdownHooks()` membuat aplikasi menutup diri pada `SIGTERM`, yaitu sinyal yang dikirim platform container pada setiap deploy: server HTTP berhenti menerima koneksi dan pool ditutup. Tanpanya, proses hanya akan berhenti begitu saja.

Tambahkan `drizzle.config.ts` ke direktori root proyek:

```typescript
@@filename(drizzle.config)
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Buat migrasi pertama dari schema, dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=notes
$ npx drizzle-kit migrate
```

Mulai ulang aplikasi. Catatan kini bertahan setelah mulai ulang, dan kesalahan konfigurasi menghentikan aplikasi sebelum melayani satu request pun:

```bash
$ DATABASE_URL=not-a-url npm run start
ERROR [ExceptionHandler] Error: Config validation error: DATABASE_URL: Invalid URL
```

#### Proses masuk pengguna dengan JWT

Siapa pun dapat membaca dan mengubah setiap catatan. Selanjutnya, pengguna mendaftar, masuk untuk mendapatkan token, dan hanya melihat catatan mereka sendiri. [`@nestjs/authentication`](/security/authentication) menangani bagian-bagian yang sensitif terhadap keamanan: melakukan hash kata sandi, menandatangani dan memverifikasi token, serta merotasi refresh token. Package ini juga mendaftarkan guard global, sehingga setiap route memerlukan pengguna yang sudah masuk kecuali Anda menandainya sebagai publik:

```bash
$ npm i --save @nestjs/authentication
```

Tambahkan secret penandatanganan ke `.env`. Panjangnya harus minimal 32 byte:

```bash
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Schema konfigurasi mewajibkannya:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  // Signs the access tokens: at least 32 bytes.
  JWT_SECRET: z.string().min(32),
});

export type Env = z.infer<typeof envSchema>;
```

Tiga tabel ditambahkan ke schema: tabel pengguna, tabel `refresh_tokens` untuk refresh token milik package tersebut, dan pemilik pada setiap catatan:

```typescript
@@filename(src/database/schema)
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (table) => [index('notes_owner_id_created_at_idx').on(table.ownerId, table.createdAt)],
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

export type Note = typeof notes.$inferSelect;
```

Hasilkan migrasi dan terapkan. `owner_id` bersifat wajib, dan catatan yang Anda buat di bagian sebelumnya tidak memiliki pemilik, jadi kosongkan tabel terlebih dahulu (di lingkungan development):

```bash
$ docker exec notes-db psql -U postgres -d notes -c "TRUNCATE notes"
$ npx drizzle-kit generate --name=users
$ npx drizzle-kit migrate
```

##### Pengguna

Package ini tidak pernah membaca tabel pengguna Anda. Package ini meminta pengguna dari kode Anda, dan kode Anda yang menentukan seperti apa pengguna tersebut:

```typescript
@@filename(src/users/user)
export interface User {
  id: string;
  email: string;
  createdAt: Date;
}
```

Repository adalah satu-satunya kode yang melihat hash kata sandi. Semua yang dikembalikannya adalah `User` tanpa hash tersebut, sehingga pengguna dapat dikembalikan dari route atau dicatat ke log tanpa membocorkan hash:

```typescript
@@filename(src/users/users.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from '../database/schema.js';
import type { User } from './user.js';

const columns = { id: users.id, email: users.email, createdAt: users.createdAt };

/** Only `User` objects leave this class: password hashes stay inside. */
@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** The new user, or `null` when the email is taken. */
  async create(email: string, passwordHash: string): Promise<User | null> {
    // One statement: two sign-ups with the same email can't both succeed.
    const [user] = await this.db
      .insert(users)
      .values({ email: normalize(email), passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning(columns);
    return user ?? null;
  }

  async findById(id: string): Promise<User | null> {
    const [user] = await this.db.select(columns).from(users).where(eq(users.id, id));
    return user ?? null;
  }

  /** For password sign-in only. */
  async findCredentials(email: string): Promise<{ user: User; passwordHash: string } | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, normalize(email)));
    if (!row) {
      return null;
    }
    const { passwordHash, ...user } = row;
    return { user, passwordHash };
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }
}

const normalize = (email: string) => email.trim().normalize('NFC').toLowerCase();
```

`GET /me` mengembalikan pengguna yang sedang masuk. `@CurrentUser()` menyuntikkan pengguna yang dimuat oleh guard autentikasi untuk request tersebut:

```typescript
@@filename(src/users/me.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from './user.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: User) {
    return user;
  }
}
```

Module pengguna mendaftarkan controller dan repository, serta mengekspor repository untuk kode autentikasi:

```typescript
@@filename(src/users/users.module)
import { Module } from '@nestjs/common';
import { MeController } from './me.controller.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [MeController],
  providers: [UsersRepository],
  exports: [UsersRepository],
})
export class UsersModule {}
```

Beri tahu package mengenai tipe pengguna Anda satu kali, dan `@CurrentUser('id')` hanya menerima kunci dari `User`:

```typescript
@@filename(src/auth/auth-types)
import type { User } from '../users/user.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
  }
}
```

##### Kata sandi dan token

`PasswordHasher` melakukan hash kata sandi dengan scrypt dari `node:crypto`, pada parameter yang direkomendasikan OWASP, di thread pool libuv. Sebuah service membungkus dua hal yang dibutuhkan controller:

```typescript
@@filename(src/auth/credentials.service)
import { ConflictException, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async register(email: string, password: string): Promise<User> {
    const user = await this.usersRepository.create(email, await this.passwordHasher.hash(password));
    if (!user) {
      throw new ConflictException('Email already registered');
    }
    return user;
  }

  /** The user, or `null` when the email or the password is wrong. */
  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.usersRepository.findCredentials(email);
    // With no account, verify() checks a dummy hash, so the response
    // time doesn't reveal which emails are registered.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found) {
      return null;
    }
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.usersRepository.updatePasswordHash(found.user.id, await this.passwordHasher.hash(password));
    }
    return found.user;
  }
}
```

`verify()` selalu memanggil `passwordHasher.verify()`, meskipun pengguna tersebut tidak ada. Mengembalikan hasil lebih awal untuk email yang tidak dikenal akan menjawab dalam beberapa milidetik, dibandingkan beberapa ratus milidetik untuk kata sandi yang salah, dan siapa pun dapat mengetahui dari waktu response email mana yang memiliki akun.

Sebuah **credential provider** mengubah request menjadi pengguna. `JwtBearerProvider` membaca header `Authorization`, memeriksa tanda tangan token, `exp`, `iss` dan `aud`, serta meneruskan klaim yang telah diverifikasi ke `validate()` Anda, yang memuat pengguna:

```typescript
@@filename(src/auth/jwt-auth.provider)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    // The key, issuer and audience come from the `accessToken` options.
    super({ realm: 'notes' });
    registry.registerProvider(this);
  }

  // Called once the signature, `exp`, `iss` and `aud` checked out.
  // Returning null (the user was deleted) rejects the token.
  validate({ sub }: JwtClaims) {
    return sub ? this.usersRepository.findById(sub) : null;
  }
}
```

Body request dari route masuk:

```typescript
@@filename(src/auth/auth.schemas)
import { z } from 'zod';

export const signUpSchema = z.object({
  email: z.email(),
  password: z.string().min(12).max(128),
});
export type SignUpDto = z.infer<typeof signUpSchema>;

// No minimum here: a password set under an older rule still signs in.
export const signInSchema = z.object({
  email: z.email(),
  password: z.string().max(128),
});
export type SignInDto = z.infer<typeof signInSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenDto = z.infer<typeof refreshTokenSchema>;
```

Controller menerbitkan token dengan `TokenService`:

```typescript
@@filename(src/auth/auth.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import {
  refreshTokenSchema,
  signInSchema,
  signUpSchema,
  type RefreshTokenDto,
  type SignInDto,
  type SignUpDto,
} from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly tokenService: TokenService,
  ) {}

  @Post('sign-up')
  async signUp(@Body({ schema: signUpSchema }) body: SignUpDto) {
    const user = await this.credentialsService.register(body.email, body.password);
    return this.tokenService.issue(user.id, { method: 'password', claims: { amr: ['pwd'] } });
  }

  @Post('token')
  @HttpCode(200)
  async token(@Body({ schema: signInSchema }) body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.tokenService.issue(user.id, { method: 'password', claims: { amr: ['pwd'] } });
  }

  // An unknown, expired or reused refresh token gets a 401.
  @Post('token/refresh')
  @HttpCode(200)
  refresh(@Body({ schema: refreshTokenSchema }) body: RefreshTokenDto) {
    return this.tokenService.refresh(body.refreshToken);
  }

  // Signs this device out. Unknown tokens get the same answer, as in RFC 7009.
  @Post('token/revoke')
  @HttpCode(204)
  async revoke(@Body({ schema: refreshTokenSchema }) body: RefreshTokenDto) {
    await this.tokenService.revoke(body.refreshToken);
  }
}
```

- `@Public()` pada class melewati autentikasi untuk keempat route ini. Setiap route lain pada aplikasi memerlukan access token yang valid.
- Route `POST` menjawab `201 Created` secara default. Menerbitkan token untuk akun yang sudah ada tidak membuat apa pun, sehingga `token` dan `refresh` menetapkan `@HttpCode(200)`.
- `issue()` mengembalikan access token yang ditandatangani dengan opsi `accessToken` dari langkah berikutnya, refresh token, dan `expiresIn`, yaitu masa berlaku access token dalam detik. `refresh()` menggunakan refresh token dan mengembalikan penerusnya beserta access token baru. Jika refresh token yang sudah digunakan muncul kembali, berarti dua pihak memegangnya—pencuri dan klien—sehingga package mencabut seluruh family token tersebut dan keduanya harus masuk kembali. Lihat [Menerbitkan token ke aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile).

##### Menyimpan refresh token

Refresh token adalah state, dan package menyimpan state melalui store yang Anda daftarkan. Tanpa store, package menyimpannya di memori, yang akan menghilangkannya saat restart dan tidak membagikannya antar-instance, serta dengan `NODE_ENV` yang disetel ke `production`, package akan menolak untuk dijalankan dengan cara tersebut. Store mengimplementasikan `RefreshTokenStore` dengan Drizzle, dan mendaftarkan dirinya sendiri dari constructor-nya:

```typescript
@@filename(src/auth/drizzle-refresh-token.store)
import { Injectable } from '@nestjs/common';
import { AuthenticationStorage, type RefreshTokenRecord, type RefreshTokenStore } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, isNull, lte, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { refreshTokens } from '../database/schema.js';

/** Refresh tokens in PostgreSQL, shared by every instance of the API. */
@Injectable()
export class DrizzleRefreshTokenStore implements RefreshTokenStore {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const [row] = await this.db.select().from(refreshTokens).where(eq(refreshTokens.id, id));
    if (!row) {
      return undefined;
    }
    const { revoked: _, usedAt, claims, ...token } = row;
    return { ...token, usedAt: usedAt ?? undefined, claims: claims ?? undefined };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.db.insert(refreshTokens).values(record);
    // Families past their absolute lifetime can go.
    // Locked in id order, like the revocations: otherwise revoking an expired family, which
    // this deletes, can deadlock with it.
    const expired = this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(lte(refreshTokens.familyExpiresAt, record.createdAt))
      .orderBy(refreshTokens.id)
      .for('update');
    await this.db.delete(refreshTokens).where(inArray(refreshTokens.id, expired));
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // Conditional: of two refreshes with the same token, one updates the row.
    const updated = await this.db
      .update(refreshTokens)
      .set({ usedAt: at })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.usedAt)))
      .returning({ id: refreshTokens.id });
    return updated.length === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.revokeRefreshTokens(eq(refreshTokens.familyId, familyId));
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const revoked = await this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.familyId, familyId), eq(refreshTokens.revoked, true)))
      .limit(1);
    return revoked.length > 0;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.revokeRefreshTokens(eq(refreshTokens.userId, userId));
  }

  /**
   * Locks the rows in id order before updating them. Parallel refreshes of a reused token each
   * revoke the family, and two multi-row UPDATEs that lock the same rows in different orders
   * deadlock: the loser would answer with a 500 instead of a 401.
   */
  private async revokeRefreshTokens(rows: SQL): Promise<void> {
    const locked = this.db.select({ id: refreshTokens.id }).from(refreshTokens).where(rows).orderBy(refreshTokens.id).for('update');
    await this.db.update(refreshTokens).set({ revoked: true }).where(inArray(refreshTokens.id, locked));
  }
}
```

`markRefreshTokenUsed()` adalah method yang paling penting. Method ini berupa satu `UPDATE` bersyarat, sehingga ketika pencuri dan klien melakukan refresh dengan token yang sama pada saat yang bersamaan, tepat satu di antaranya yang menang, dan percobaan pihak lainnya akan mencabut family token tersebut. Store yang membaca baris, memeriksa `usedAt`, lalu menulisnya akan meloloskan keduanya. [Kontrak store](/security/authentication#kontrak-store) mencantumkan aturan untuk setiap method, dan [pengujian](/tutorials/rest-api-jwt-authentication#uji-aplikasi) di akhir tutorial ini memeriksanya.

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { DrizzleRefreshTokenStore } from './drizzle-refresh-token.store.js';
import { JwtAuth } from './jwt-auth.provider.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [JwtAuth, CredentialsService, DrizzleRefreshTokenStore],
})
export class AuthModule {}
```

##### Mendaftarkan module

Daftarkan `AuthenticationModule` di root module, beserta key, issuer, audience, dan masa berlaku access token, serta masa berlaku refresh token:

```typescript
@@filename(src/app.module)
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
// ...

@Module({
  imports: [
    ObserveModule.forRoot({
      // ...
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      // ...
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'notes-api',
          audience: 'notes-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    UsersModule,
    AuthModule,
    NotesModule,
  ],
  providers: [{ provide: APP_PIPE, useClass: StandardSchemaValidationPipe }],
})
export class AppModule {}
```

Dengan secret sebagai key, token ditandatangani menggunakan HS256. Access token berlaku selama 15 menit, refresh token 30 hari, dan satu family refresh token paling lama 90 hari, seberapa sering pun dirotasi. Masa berlaku berupa milidetik atau string seperti `'15m'`; tidak seperti `@nestjs/jwt`, angka biasa bukanlah detik.

##### Catatan adalah milik pemiliknya

Setiap query catatan sekarang menyertakan pemiliknya. Service menerima id pengguna sebagai argumen pertamanya:

```typescript
@@filename(src/notes/notes.service)
import { and, desc, eq } from 'drizzle-orm';
// ...

@Injectable()
export class NotesService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll(ownerId: string, { limit, offset }: ListNotesQuery): Promise<Note[]> {
    return this.db
      .select()
      .from(notes)
      .where(eq(notes.ownerId, ownerId))
      .orderBy(desc(notes.createdAt), desc(notes.id))
      .limit(limit)
      .offset(offset);
  }

  async findOne(ownerId: string, id: string): Promise<Note> {
    const [note] = await this.db.select().from(notes).where(this.owned(ownerId, id));
    return note ?? notFound();
  }

  async create(ownerId: string, dto: CreateNoteDto): Promise<Note> {
    const [note] = await this.db
      .insert(notes)
      .values({ ...dto, ownerId })
      .returning();
    return note;
  }

  async update(ownerId: string, id: string, dto: UpdateNoteDto): Promise<Note> {
    // One conditional statement: no read-then-write window, and another
    // user's note is as missing as one that doesn't exist.
    const [note] = await this.db
      .update(notes)
      .set({ ...dto, updatedAt: new Date() })
      .where(this.owned(ownerId, id))
      .returning();
    return note ?? notFound();
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const deleted = await this.db.delete(notes).where(this.owned(ownerId, id)).returning({ id: notes.id });
    if (deleted.length === 0) {
      notFound();
    }
  }

  private owned(ownerId: string, id: string) {
    return and(eq(notes.id, id), eq(notes.ownerId, ownerId));
  }
}
```

Pemilik menjadi bagian dari klausa `WHERE` setiap pernyataan alih-alih diperiksa setelah pembacaan, sehingga tidak ada yang terlupa dan tidak ada celah antara pemeriksaan dan penulisan. Catatan milik orang lain mendapatkan 404, jawaban yang sama dengan catatan yang tidak ada, yang tidak memberi tahu siapa pun id mana yang sedang digunakan.

Controller meneruskan id pengguna yang sedang masuk, dengan `@CurrentUser('id')`:

```typescript
@@filename(src/notes/notes.controller)
import { CurrentUser } from '@nestjs/authentication';
// ...

@Controller('notes')
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  findAll(@CurrentUser('id') userId: string, @Query({ schema: listNotesQuerySchema }) query: ListNotesQuery) {
    return this.notesService.findAll(userId, query);
  }

  @Get(':id')
  findOne(@CurrentUser('id') userId: string, @Param('id', noteId) id: string) {
    return this.notesService.findOne(userId, id);
  }

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createNoteSchema }) dto: CreateNoteDto) {
    return this.notesService.create(userId, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser('id') userId: string,
    @Param('id', noteId) id: string,
    @Body({ schema: updateNoteSchema }) dto: UpdateNoteDto,
  ) {
    return this.notesService.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser('id') userId: string, @Param('id', noteId) id: string) {
    return this.notesService.remove(userId, id);
  }
}
```

Restart aplikasi. Saat startup, module mencatat rantai provider dan tempat penyimpanan refresh token:

```bash
LOG [AuthenticationModule] AuthenticationRegistry: providers JwtAuth
LOG [AuthenticationModule] AuthenticationStorage: DrizzleRefreshTokenStore (refreshTokens)
```

Request tanpa token mendapatkan 401 yang menyebutkan apa yang diterima oleh API:

```bash
$ curl -i localhost:3000/notes
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="notes"
{"message":"Unauthorized","statusCode":401,"errorCode":"missing_credentials"}
```

Daftar. Response memuat token (dipersingkat di sini dan di bawah):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"6fUCXRhy1e5O-3wb...","expiresIn":900}
```

Gunakan access token untuk catatan:

```bash
$ TOKEN=eyJhbGciOiJIUzI1NiIs...
$ curl localhost:3000/notes -H "Authorization: Bearer $TOKEN" --json '{"title":"Ship the guide"}'
{"id":"30694f2b-551c-40ab-b0ed-f789acd6381b","ownerId":"43bec047-ad99-4c34-b3e7-3f415127213d","title":"Ship the guide","body":"","createdAt":"2026-11-19T19:57:21.213Z","updatedAt":"2026-11-19T19:57:21.213Z"}
$ curl localhost:3000/me -H "Authorization: Bearer $TOKEN"
{"id":"43bec047-ad99-4c34-b3e7-3f415127213d","email":"ada@example.com","createdAt":"2026-11-19T19:57:21.095Z"}
```

Pengguna kedua yang mendaftar mendapatkan 404 untuk catatan Ada, dan daftar kosong. Ketika access token kedaluwarsa, klien menukar refresh token dengan yang baru. Menggunakan refresh token yang sama dua kali akan mencabut family-nya, sehingga penerusnya pun berhenti berfungsi:

```bash
$ curl localhost:3000/auth/token/refresh --json '{"refreshToken":"6fUCXRhy1e5O-3wb..."}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"6CnPc_hiBJUwDubp...","expiresIn":900}
$ curl localhost:3000/auth/token/refresh --json '{"refreshToken":"6fUCXRhy1e5O-3wb..."}'
{"message":"Refresh token reused","error":"Unauthorized","statusCode":401}
$ curl localhost:3000/auth/token/refresh --json '{"refreshToken":"6CnPc_hiBJUwDubp..."}'
{"message":"Refresh token invalid","error":"Unauthorized","statusCode":401}
```

Access token yang dimanipulasi atau kedaluwarsa mendapatkan 401 yang memberi tahu klien alasannya, sebagaimana dijelaskan oleh RFC 6750:

```bash
WWW-Authenticate: Bearer realm="notes", error="invalid_token", error_description="invalid signature"
```

#### Membatasi laju proses masuk

Tidak ada yang menghentikan skrip untuk mencoba kata sandi secepat server menjawab. [`@nestjs/throttler`](/security/rate-limiting) membatasi laju request:

```bash
$ npm i --save @nestjs/throttler
```

Pembatasan berdasarkan alamat IP saja terlalu kasar untuk proses masuk: pengguna di balik satu alamat kantor atau operator seluler membaginya bersama. Gunakan dua [definisi throttler](/security/rate-limiting#beberapa-definisi-throttler), seperti yang dilakukan oleh [bab autentikasi](/security/authentication#batasi-laju-rate-limit-proses-masuk). `default` menghitung per alamat IP pada setiap route, dan `account` menghitung per email dan alamat IP di mana pun body request menyebutkan sebuah akun:

```typescript
@@filename(src/auth/account-email)
/** The address the request body names, trimmed, lowercased and in Unicode NFC, or `''`. */
export function accountEmail(req: { body?: { email?: unknown } }): string {
  const email = req.body?.email;
  return typeof email === 'string' ? email.trim().normalize('NFC').toLowerCase() : '';
}
```

Daftarkan kedua definisi di root module, dengan `ThrottlerGuard` sebagai guard global:

```typescript
@@filename(src/app.module)
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { accountEmail } from './auth/account-email.js';
// ...

@Module({
  imports: [
    // ...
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
    NotesModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

Guard throttler didaftarkan di root module, sehingga berjalan sebelum guard autentikasi, dan request dengan token tebakan juga dihitung terhadap batas tersebut. Perketat route masuk:

```typescript
@@filename(src/auth/auth.controller)
import { SkipThrottle, Throttle, hours, minutes } from '@nestjs/throttler';
// ...

@SkipThrottle({ account: true })
@Throttle({ default: { limit: 10, ttl: hours(1) } })
@Post('sign-up')
// ...

@Throttle({
  default: { limit: 30, ttl: minutes(15) },
  account: { limit: 5, ttl: minutes(15) },
})
@Post('token')
// ...
```

Pendaftaran menyebutkan alamat baru setiap kali, sehingga melewati batas `account` dan sebagai gantinya dibatasi per alamat IP. Setelah lima kata sandi yang salah untuk satu akun, percobaan keenam mendapatkan 429, sementara akun lain masih dapat masuk dari alamat yang sama:

```bash
$ curl -i localhost:3000/auth/token --json '{"email":"dave@example.com","password":"guess 6"}'
HTTP/1.1 429 Too Many Requests
Retry-After-account: 900
{"statusCode":429,"message":"ThrottlerException: Too Many Requests"}
```

> info **Petunjuk** Throttler menghitung di memori secara default, sehingga setiap instance menghitung secara terpisah. Dengan lebih dari satu instance, gunakan [penyimpanan](/security/rate-limiting#penyimpanan) bersama seperti Redis. Di balik load balancer, teruskan opsi `trustProxy` ke `NodeAdapter` (lihat [opsi Node adapter](/http/performance#opsi-node-adapter)), sehingga pelacak melihat alamat klien alih-alih alamat proxy.

#### Menetapkan header keamanan dan CORS

Dua pengaturan lagi berada di tepi setiap API yang dipanggil oleh browser. Header keamanan memberi tahu browser untuk mengaktifkan perlindungan seperti menolak menampilkan halaman dalam frame, atau menebak tipe konten response. CORS menentukan skrip situs web mana yang boleh memanggil API dari browser pengunjung dan membaca jawabannya.

`app.useSecurityHeaders()`, yang terintegrasi ke dalam Nest sejak v12.1, mengirimkan header yang akan dikirim oleh [Helmet](https://helmetjs.github.io/), dengan nilai default-nya, dan tidak memerlukan package tambahan (lihat [Header keamanan](/security/helmet)). Panggil tepat setelah membuat aplikasi, sehingga header-nya ada di setiap response, termasuk error. CORS mengambil origin dari konfigurasi:

```typescript
@@filename(src/main)
// ...

const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
});
app.useSecurityHeaders();
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) });

await app.listen(config.get('PORT', { infer: true }));
```

Origin berupa variabel yang dipisahkan koma, yang diubah oleh schema konfigurasi menjadi daftar URL, dan ditolak saat startup jika salah satunya bukan URL:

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
});

export type Env = z.infer<typeof envSchema>;
```

Cantumkan origin aplikasi web Anda di `.env`:

```bash
CORS_ORIGINS=https://app.example.com
```

- **Tidak ada origin yang diizinkan secara default.** Dipanggil tanpa `origin`, `enableCors()` menjawab setiap situs web dengan `Access-Control-Allow-Origin: *`, sehingga halaman mana pun yang dikunjungi pengguna yang sedang masuk dapat memanggil API dari browser mereka dan membaca jawabannya (lihat [Origin yang diizinkan secara default](/security/cors#origin-yang-diizinkan-secara-default)). Dengan daftar kosong, tidak ada situs web yang bisa; `curl`, aplikasi seluler, dan server lain tidak terpengaruh, karena CORS diterapkan oleh browser.
- **Tidak ada opsi `credentials`.** API melakukan autentikasi dengan bearer token, yang dikirim oleh aplikasi web di header `Authorization` itu sendiri. Cookie, dan `credentials: true` yang menyertainya, tidak terlibat.
- **Swagger UI tetap berfungsi.** Swagger UI memuat skrip dan stylesheet-nya dari aplikasi, yang diizinkan oleh `Content-Security-Policy` default. Namun, jika disajikan melalui HTTP biasa dari mana pun selain `localhost`, asetnya ditingkatkan ke HTTPS dan gagal dimuat; lihat [Swagger UI dan IDE GraphQL](/security/helmet#swagger-ui-dan-ide-graphql).

Setiap response sekarang membawa header tersebut (sebagian dihilangkan di sini):

```bash
$ curl -i localhost:3000/health/live
HTTP/1.1 200 OK
Content-Security-Policy: default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
...
```

Browser bertanya terlebih dahulu sebelum melakukan `PATCH` lintas origin dengan header `Authorization`. Origin yang terdaftar mendapatkan jawabannya:

```bash
$ curl -i -X OPTIONS localhost:3000/notes -H "Origin: https://app.example.com" -H "Access-Control-Request-Method: PATCH" -H "Access-Control-Request-Headers: authorization,content-type"
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://app.example.com
Vary: Origin, Access-Control-Request-Headers
Access-Control-Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE
Access-Control-Allow-Headers: authorization,content-type
```

Origin lainnya tidak mendapatkan header `Access-Control-Allow-Origin`, sehingga browser-nya menolak untuk mengirimkan request:

```bash
$ curl -i -X OPTIONS localhost:3000/notes -H "Origin: https://evil.example" -H "Access-Control-Request-Method: PATCH" -H "Access-Control-Request-Headers: authorization"
HTTP/1.1 204 No Content
Vary: Origin, Access-Control-Request-Headers
Access-Control-Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE
Access-Control-Allow-Headers: authorization
```

#### Mendeskripsikan API dengan OpenAPI

[`@nestjs/swagger`](/openapi/introduction) menghasilkan dokumen OpenAPI dari controller. Zod 4.2 dan versi lebih baru mengekspos JSON Schema sendiri, sehingga body request dan parameter query berasal dari schema yang sama dengan yang memvalidasinya, tanpa perlu konfigurasi apa pun (lihat [Standard Schema](/openapi/introduction#standard-schema-zod-valibot)):

```bash
$ npm i --save @nestjs/swagger
```

Bangun dokumen dan sajikan Swagger UI dari `main.ts`. `addSecurityRequirements('bearer')` menyatakan bahwa setiap operasi membutuhkan bearer token, sesuai cara kerja API: guard autentikasi bersifat global, dan hanya route yang ditandai `@Public()` yang melewatinya:

```typescript
@@filename(src/main)
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
// ...

const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
});
app.useSecurityHeaders();
// ...

const document = new DocumentBuilder()
  .setTitle('Notes API')
  .setVersion('1.0')
  .addBearerAuth()
  .addSecurityRequirements('bearer')
  .build();
SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));
```

Swagger tidak mengetahui tentang `@Public()`, jadi tandai route publik untuknya juga. `@ApiSecurity()` dengan persyaratan kosong memberi tahu OpenAPI bahwa suatu operasi tidak memerlukan autentikasi, dan Swagger UI tidak menampilkan ikon gembok di sampingnya:

```typescript
@@filename(src/auth/auth.controller)
import { ApiSecurity } from '@nestjs/swagger';
// ...

@Public()
@ApiSecurity({})
@Controller('auth')
export class AuthController {
  // ...
}
```

Swagger UI berada di `http://localhost:3000/docs`, dan dokumennya di `http://localhost:3000/docs-json`. Masukkan token di bawah **Authorize**, dan Swagger UI mengirimkannya bersama setiap request yang membutuhkannya. Body `POST /notes` di sana adalah schema Zod yang telah dikonversi:

```json
{
  "type": "object",
  "properties": {
    "title": { "type": "string", "minLength": 1, "maxLength": 200 },
    "body": { "default": "", "type": "string", "maxLength": 10000 }
  },
  "required": ["title"]
}
```

#### Tambahkan health check

Platform kontainer menanyakan dua hal: apakah prosesnya masih hidup, dan apakah ia dapat melayani request saat ini. [`@nestjs/terminus`](/reliability/terminus) menjawab keduanya:

```bash
$ npm i --save @nestjs/terminus
```

Terminus tidak memiliki indicator untuk Drizzle, sehingga readiness check menjalankan sebuah query melalui [custom indicator](/reliability/terminus#indikator-kesehatan-kustom):

```typescript
@@filename(src/health/database.health)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { HealthIndicatorService } from '@nestjs/terminus';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @InjectDrizzle() private readonly db: NodePgDatabase,
  ) {}

  isHealthy(key: string) {
    return this.healthIndicatorService
      .check(key)
      .attempt(async () => {
        await this.db.execute(sql`select 1`);
      })
      .withTimeout('1s');
  }
}
```

Controller mengekspos kedua pemeriksaan tersebut secara publik dan di luar batas rate limit:

```typescript
@@filename(src/health/health.controller)
import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiSecurity } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { DatabaseHealthIndicator } from './database.health.js';

@Public()
@ApiSecurity({})
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.database.isHealthy('database')]);
  }
}
```

Health module mengimpor Terminus dan menyediakan indicator tersebut:

```typescript
@@filename(src/health/health.module)
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DatabaseHealthIndicator } from './database.health.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator],
})
export class HealthModule {}
```

Tambahkan `HealthModule` ke dalam imports dari `AppModule`. Pemeriksaan ini bersifat publik dan melewati rate limit, karena platform memanggilnya setiap beberapa detik. Liveness check tidak memeriksa database: restart tidak akan memperbaikinya. Ketika database berhenti merespons, readiness check akan gagal dalam batas timeout satu detik, dan platform berhenti mengirim trafik ke instance tersebut hingga pemeriksaan kembali berhasil:

```bash
$ curl localhost:3000/health/ready
{"status":"ok","info":{"database":{"responseTime":2,"status":"up"}},"error":{},"details":{"database":{"responseTime":2,"status":"up"}}}
$ docker pause notes-db
$ curl -i localhost:3000/health/ready
HTTP/1.1 503 Service Unavailable
{"status":"error","info":{},"error":{"database":{"message":"timeout of 1000ms exceeded","responseTime":1001,"status":"down"}},"details":{"database":{"message":"timeout of 1000ms exceeded","responseTime":1001,"status":"down"}}}
$ docker unpause notes-db
```

#### Catat log dalam format JSON

Dalam mode development, logger Nest menulis baris yang mudah dibaca. Di production, platform mengumpulkan apa yang ditulis proses ke stdout, dan pencarian log jauh lebih berguna ketika setiap baris merupakan objek JSON yang dapat difilter berdasarkan level, context, atau field apa pun. `ConsoleLogger` milik Nest menulis JSON secara langsung (lihat [pencatatan log JSON](/application/logger#json-logging)):

```typescript
@@filename(src/main)
import { ConsoleLogger } from '@nestjs/common';
// ...

const production = process.env.NODE_ENV === 'production';
const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  logger: new ConsoleLogger({
    // One JSON object per line in production; readable text in development.
    json: production,
    // Masks these properties wherever they appear in a logged object.
    redact: ['password', 'authorization', 'accessToken', 'refreshToken'],
  }),
});
app.useSecurityHeaders();
// ...
```

- **Logger dibuat sebelum `ConfigModule` membaca `.env`**, sehingga ia membaca `NODE_ENV` dari environment proses, tempat platform Anda menetapkannya di production.
- **`redact` adalah jaring pengaman.** Di mana pun sebuah property dengan salah satu nama ini muncul dalam objek yang dicatat, pada kedalaman apa pun dan dalam huruf besar/kecil apa pun, nilainya ditulis sebagai `"[REDACTED]"`. Ketika suatu hari seseorang mencatat seluruh body request atau header saat melakukan debugging, kata sandi dan token tetap tidak masuk ke dalam log. Ini mencakup objek, bukan string: pesan itu sendiri dicetak apa adanya, jadi jangan pernah menginterpolasi nilai rahasia ke dalamnya (lihat [Menyensor nilai sensitif](/application/logger#redacting-sensitive-values)).

Sebuah baris log yang layak dimiliki: proses masuk yang gagal, dengan alamat sebagai parameter terstruktur, bukan di dalam pesan:

```typescript
@@filename(src/auth/auth.controller)
import { Body, Controller, HttpCode, Logger, Post, UnauthorizedException } from '@nestjs/common';
// ...

export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  // ...
  async token(@Body({ schema: signInSchema }) body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      this.logger.warn('Sign-in failed', { email: body.email });
      throw new UnauthorizedException('Invalid email or password');
    }
    // ...
  }
}
```

Kata sandi yang salah pada mode development:

```bash
WARN [AuthController] Sign-in failed { email: 'ada@example.com' }
```

Hal yang sama di production, dengan `NODE_ENV=production`:

```json
{"level":"warn","pid":19998,"timestamp":1795163181664,"message":"Sign-in failed","context":"AuthController","params":{"email":"ada@example.com"}}
```

Pencarian log kini dapat menghitung jumlah proses masuk yang gagal per alamat, yang merupakan cara Anda mengetahui seseorang mencoba menebak satu akun meskipun ada rate limit. Dengan [NestJS Observe](/observability/overview) terpasang, setiap baris yang ditulis selama sebuah request juga membawa trace id dari request tersebut (lihat [Pencatatan log di production](/application/logger#logging-in-production)).

#### Uji aplikasi

Pengujian end-to-end menjalankan `AppModule` yang asli dengan dua perubahan. Database yang digunakan adalah [PGlite](https://pglite.dev), PostgreSQL yang dikompilasi ke WebAssembly, dengan migrasi asli yang diterapkan, sehingga pengujian tidak memerlukan server. Dan `PasswordHasher` menggunakan biaya scrypt yang lebih ringan, karena konfigurasi default sengaja memakan beberapa ratus milidetik dan 128 MiB memori per hash. Pengujian menggunakan pengaturan Vitest dari proyek Nest standar, dan mengirim request dengan `app.inject()`, yang disediakan oleh adapter Node, sehingga tidak memerlukan server yang mendengarkan koneksi:

```bash
$ npm i --save-dev @nestjs/testing vitest vite @electric-sql/pglite
```

Konfigurasi pengujian memberikan environment kepada aplikasi yang divalidasi saat startup:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    env: {
      DATABASE_URL: 'postgres://unused-in-tests',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
    },
  },
});
```

Pengujian mencakup request tanpa token, catatan yang hanya dapat dilihat oleh pemiliknya, dan rotasi refresh token:

```typescript
@@filename(test/notes.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { AppModule } from '../src/app.module.js';

describe('Notes API (e2e)', () => {
  const pglite = new PGlite(); // PostgreSQL in-process: no server to start
  let app: NestNodeApplication;

  beforeAll(async () => {
    const db = drizzle({ client: pglite });
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ accessToken: string; refreshToken: string }>();
  }

  it('rejects requests without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/notes' });
    expect(res.statusCode).toBe(401);
  });

  it('creates, updates and lists notes for their owner only', async () => {
    const ada = await signUp('ada@example.com');
    const bob = await signUp('bob@example.com');
    const asAda = { authorization: `Bearer ${ada.accessToken}` };
    const asBob = { authorization: `Bearer ${bob.accessToken}` };

    const created = await app.inject({
      method: 'POST',
      url: '/notes',
      headers: asAda,
      payload: { title: 'Buy milk', body: '2 litres' },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();

    const nulled = await app.inject({ method: 'PATCH', url: `/notes/${id}`, headers: asAda, payload: { title: null } });
    expect(nulled.statusCode).toBe(400);

    const renamed = await app.inject({ method: 'PATCH', url: `/notes/${id}`, headers: asAda, payload: { title: 'Buy oat milk' } });
    expect(renamed.json()).toMatchObject({ title: 'Buy oat milk', body: '2 litres' });

    const stolen = await app.inject({ method: 'GET', url: `/notes/${id}`, headers: asBob });
    expect(stolen.statusCode).toBe(404);
    const bobsList = await app.inject({ method: 'GET', url: '/notes', headers: asBob });
    expect(bobsList.json()).toEqual([]);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const { refreshToken } = await signUp('carol@example.com');
    const refresh = (token: string) =>
      app.inject({ method: 'POST', url: '/auth/token/refresh', payload: { refreshToken: token } });

    const first = await refresh(refreshToken);
    expect(first.statusCode).toBe(200);
    const successor = first.json<{ refreshToken: string }>().refreshToken;

    expect((await refresh(refreshToken)).statusCode).toBe(401); // reused: the family is revoked
    expect((await refresh(successor)).statusCode).toBe(401);
  });
});
```

PGlite memiliki satu koneksi, sehingga dua request tidak pernah benar-benar saling berlomba (race) di sana. Jaminan pada penyimpanan refresh token berkaitan dengan kondisi race, jadi ujilah penyimpanan itu sendiri pada server PostgreSQL yang sesungguhnya, dengan connection pool, terhadap kasus-kasus yang disediakan oleh `@nestjs/authentication/testing`. `concurrent: true` menambahkan refresh paralel untuk satu token, yang akan menggagalkan penyimpanan yang membaca terlebih dahulu lalu menulis:

```typescript
@@filename(test/refresh-token.store.e2e-spec)
import { fileURLToPath } from 'node:url';
import { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { DrizzleRefreshTokenStore } from '../src/auth/drizzle-refresh-token.store.js';

// A real PostgreSQL with a pool, where parallel calls really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('DrizzleRefreshTokenStore', () => {
  const pool = new Pool({ connectionString: url });
  const db = drizzle({ client: pool });

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  });
  afterAll(() => pool.end());

  /** The store on an empty table, registered nowhere: the suite builds its own registry. */
  async function emptyStore() {
    await pool.query('TRUNCATE refresh_tokens');
    return { refreshTokens: new DrizzleRefreshTokenStore(db, new AuthenticationStorage()) };
  }

  for (const c of authenticationStoreContract(emptyStore, { contracts: ['refreshTokens'], concurrent: true })) {
    it(c.name, c.run);
  }
});
```

Tambahkan sebuah skrip ke `package.json`, lalu jalankan keduanya pada database masing-masing (pengujian penyimpanan akan mengosongkan tabelnya):

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Buat database pengujian sekali saja, lalu jalankan kedua file:

```bash
$ docker exec notes-db psql -U postgres -c "CREATE DATABASE notes_test"
$ TEST_DATABASE_URL=postgres://postgres:notes@localhost:5432/notes_test npm run test:e2e

 Test Files  2 passed (2)
      Tests  8 passed (8)
```

#### Daftar periksa production

- **Atur `NODE_ENV` ke `production`.** Module autentikasi kemudian akan menolak untuk dijalankan selama fitur yang digunakannya tidak memiliki penyimpanan, alih-alih menyimpan token di memori satu proses.
- **Simpan `JWT_SECRET` di penyimpanan rahasia (secret store) platform Anda**, yang disuntikkan saat runtime, bukan di dalam image atau file `.env` yang di-commit. Siapa pun yang memilikinya dapat menandatangani token untuk pengguna mana pun.
- **Jalankan `drizzle-kit migrate` sebagai langkah rilis**, sebelum versi baru dijalankan, bukan dari setiap instance saat startup.
- **Atur `CORS_ORIGINS` ke origin aplikasi web Anda**, beserta skemanya (`https://`) dan tanpa path. Biarkan kosong jika tidak ada browser yang memanggil API.
- **Kumpulkan log JSON dari stdout** menggunakan log driver platform Anda, alih-alih menulis file dari dalam proses.
- **Gunakan penyimpanan bersama untuk throttler** setelah Anda menjalankan lebih dari satu instance, dan teruskan `trustProxy` ke `NodeAdapter` di balik load balancer.
- **Sesuaikan ukuran server untuk scrypt.** Setiap hash pada biaya default menggunakan 128 MiB, pada thread pool libuv (empat thread kecuali Anda mengatur `UV_THREADPOOL_SIZE`). Lonjakan proses masuk akan saling mengantre; throttler membatasinya.
- **Arahkan probe platform ke health check**: liveness ke `/health/live`, readiness ke `/health/ready`. Shutdown hook dalam keadaan aktif, sehingga `SIGTERM` saat deploy akan menutup server dan pool sebelum proses keluar.
- **Berikan pasangan kunci Observe tersendiri untuk production**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` pada environment platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian merekam request per route beserta latensi dan tingkat kegagalannya, trace dari masing-masing request beserta query SQL-nya, dan error yang tidak tertangani yang dikelompokkan menjadi defect, dengan email ketika muncul defect baru (lihat [Pemantauan error](/observability/error-monitoring)). Shutdown hook dalam keadaan aktif, sehingga SDK mengirimkan batch terakhirnya saat menerima `SIGTERM` pada proses deploy.
- **Tentukan apa yang diakhiri oleh reset kata sandi atau perangkat yang dicuri.** `TokenService.revokeAll()` mencabut setiap refresh token milik seorang pengguna, dan access token yang telah diterbitkan akan kedaluwarsa dalam 15 menit.

[Daftar periksa bab autentikasi](/security/authentication#daftar-periksa-produksi) mencakup sisanya, untuk saat API menambahkan sesi bagi aplikasi web, verifikasi email, atau autentikasi dua faktor.

#### Langkah selanjutnya

API telah memiliki bagian-bagian yang dibutuhkan sebagian besar API production, dan masing-masing dapat dikembangkan dari babnya:

- Izinkan pengguna mereset kata sandi yang terlupa dan memverifikasi alamat email mereka: [Autentikasi](/security/authentication#verifikasi-alamat-email).
- Bagikan catatan, dengan izin yang diperiksa per rekaman: [Otorisasi](/security/authorization).
- Kirim email, atau jalankan pekerjaan di latar belakang: [Mail](/application/mail) dan [Queues](/application/queues).
- Lihat apa yang dilakukannya di production, request demi request: [Observability](/observability/overview).
- Bangun di atas fondasi yang sama: [backend e-commerce](/tutorials/ecommerce-backend), [backend SaaS multi-tenant](/tutorials/multi-tenant-saas), [API manajemen proyek](/tutorials/project-management-api), [backend obrolan waktu nyata](/tutorials/realtime-chat), [sistem pemesanan](/tutorials/booking-system), [email dan pekerjaan latar belakang](/tutorials/background-jobs), [layanan unggah file](/tutorials/file-uploads), atau [backend obrolan AI](/tutorials/ai-chat-backend).
