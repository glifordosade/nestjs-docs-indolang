### Membangun backend obrolan AI di Node.js yang mengalirkan jawaban secara stream

Bangun backend chatbot AI di Node.js dengan NestJS: tool yang hanya membaca data milik pengguna sendiri, jawaban yang dialirkan secara stream ke browser, dan percakapan yang tersimpan.

Asisten ini bekerja di atas API catatan: pengguna yang sudah masuk bertanya tentang catatan mereka, model mencarinya dengan tool yang berjalan sebagai pengguna tersebut, dan jawaban dialirkan secara stream ke browser saat model menuliskannya. Memanggil model hanya membutuhkan beberapa baris kode. Pekerjaan sesungguhnya ada pada hal-hal di sekitar panggilan tersebut: model tidak boleh membaca catatan pengguna lain, browser yang ditutup di tengah jawaban harus menghentikan panggilan berbayar, riwayat yang dikirim ke model harus tetap dalam batas anggaran, dan klik ganda pada tombol kirim tidak boleh memulai dua jawaban. Tutorial ini menghabiskan waktunya pada bagian-bagian tersebut.

Di akhir tutorial, API ini akan:

- Memanggil model yang dikonfigurasi sekali, dari lingkungan, melalui [`@nestjs/ai`](/ai/overview): dengan timeout, retry, batas token output untuk setiap panggilan model, dan anggaran token untuk setiap jawaban.
- Memberikan tiga tool kepada model untuk mengelola catatan, yang berjalan sebagai pengguna yang sudah masuk dan tidak dapat menjangkau catatan milik siapa pun selain dirinya.
- Mengalirkan setiap jawaban sebagai server-sent events, dalam protokol stream pesan UI dari AI SDK yang dibaca oleh `useChat()`, dan membatalkan panggilan model saat browser ditutup.
- Menyimpan percakapan di PostgreSQL, menjawab satu pesan dalam satu waktu per percakapan, dan mengirimkan riwayat terbaru kepada model yang sesuai dengan anggaran.
- Membatasi berapa banyak pesan yang dikirim setiap pengguna per jam.
- Menjalankan pengujian end-to-end dan server pengembangan dengan model palsu alih-alih provider asli, sehingga keduanya tidak memerlukan kunci API.

Tutorial ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna menggunakan access token dan refresh token, memvalidasi request dengan Zod, dan menyimpan catatan di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan kembali bagian-bagian tersebut.

Berikut adalah endpoint-endpoint yang ada, dan bagian yang menambahkan masing-masing endpoint:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /notes`, `GET /notes/:id`, `POST /notes`, `PATCH /notes/:id`, `DELETE /notes/:id`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/ai-chat-backend#mulai-dari-api-jwt) |
| `POST /conversations`, `GET /conversations`, `GET /conversations/:id`, `DELETE /conversations/:id` | [Simpan percakapan](/tutorials/ai-chat-backend#menyimpan-percakapan) |
| `POST /conversations/:id/messages` | [Alirkan jawaban](/tutorials/ai-chat-backend#melakukan-stream-jawaban) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-ai-chat-backend](https://github.com/nestjs/example-ai-chat-backend), lengkap dengan pengujian dan alur kerja CI-nya.

Anda memerlukan Node.js 22 atau lebih baru dan server PostgreSQL. Untuk jawaban asli, Anda juga memerlukan kunci API dari provider model; tutorial ini menggunakan milik Anthropic, seperti halnya [bab AI](/ai/overview). Setiap jawaban model di halaman ini berasal dari `FakeModel`, model berskrip dari `@nestjs/ai/testing`: model asli menulis teks yang berbeda dan memutuskan sendiri tool mana yang akan dipanggil, tetapi tool, stream, riwayat, dan batasan di sekitarnya menjalankan kode yang sama.

#### Mulai dari API JWT

Buat proyek, dan instal semua yang digunakan oleh tutorial ini. Ini adalah package-package dari tutorial JWT ditambah `@nestjs/ai`, `@nestjs/resilience` yang kebijakannya digunakan untuk menjalankan panggilan model, [AI SDK](https://ai-sdk.dev) (`ai`), dan provider Anthropic-nya:

```bash
$ npm i -g @nestjs/cli
$ nest new notes-assistant --minimal
$ cd notes-assistant
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/throttler @nestjs/swagger @nestjs/terminus @nestjs/ai @nestjs/resilience ai @ai-sdk/anthropic
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas berikut dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/main.ts`, `src/database/schema.ts`, dan `drizzle.config.ts`
- semua berkas di bawah `src/auth/`, `src/users/`, `src/health/`, dan `src/notes/`
- `test/refresh-token.store.e2e-spec.ts`

Abaikan folder `drizzle/` dari tutorial JWT, karena migrasi pertama aplikasi ini berasal dari schema-nya sendiri, dan `test/notes.e2e-spec.ts`, yang berjalan di PGlite: pengujian tutorial ini memerlukan server PostgreSQL. `src/config.ts`, `src/app.module.ts`, dan `vitest.config.e2e.ts` ditampilkan secara lengkap di bawah ini. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Jalankan database, lalu tambahkan URL-nya dan `JWT_SECRET` ke `.env`, seperti di tutorial JWT. Tanpa kunci API, atur `AI_MODEL=fake`, yang dijelaskan di bagian berikutnya:

```bash
$ docker run -d --name assistant-db -e POSTGRES_PASSWORD=assistant -e POSTGRES_DB=assistant -p 5432:5432 postgres:17
```

URL-nya dimasukkan ke `.env`, bersama dengan secret penandatanganan dan pengaturan model:

```bash
DATABASE_URL=postgres://postgres:assistant@localhost:5432/assistant
# Generate with: openssl rand -base64 32
JWT_SECRET=
# Either your Anthropic API key...
# ANTHROPIC_API_KEY=
# ...or the scripted model, which needs none (development only).
AI_MODEL=fake
```

#### Konfigurasi model

`@nestjs/ai` mendaftarkan model berdasarkan nama, dan setiap panggilan melalui `AiService` berjalan di bawah timeout, retry, dan batasan dari model serta module-nya (lihat [Models](/ai/models)). Konfigurasikan model sekali, dari lingkungan. Schema konfigurasi mendapatkan tiga variabel tambahan:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z
  .object({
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
    // An Anthropic model id, or `fake` for a scripted model that needs no API key.
    AI_MODEL: z.string().min(1).default('claude-opus-5-5'),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    // The most output tokens of one model call: an answer makes up to `maxSteps` of them.
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1).max(8_000).default(1_000),
  })
  .superRefine((env, ctx) => {
    if (env.AI_MODEL === 'fake' && env.NODE_ENV === 'production') {
      ctx.addIssue({ code: 'custom', path: ['AI_MODEL'], message: 'The fake model is for development and tests' });
    }
    if (env.AI_MODEL !== 'fake' && !env.ANTHROPIC_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['ANTHROPIC_API_KEY'], message: `Required for the model ${env.AI_MODEL}` });
    }
  });

export type Env = z.infer<typeof envSchema>;
```

- `AI_MODEL` adalah id model di Anthropic, `claude-opus-5-5` kecuali Anda mengatur yang lain. `fake` memilih model berskrip, untuk pengembangan dan pengujian, dan schema menolaknya di produksi.
- `ANTHROPIC_API_KEY` diperlukan untuk model lainnya, sehingga kunci yang hilang akan menghentikan aplikasi saat startup alih-alih saat pertanyaan pertama.
- `AI_MAX_OUTPUT_TOKENS` membatasi output dari setiap panggilan model. Satu jawaban melakukan paling banyak lima panggilan model (`maxSteps` di bawah), sehingga ia menulis paling banyak lima kali lipat dari jumlah tersebut.

Root module membangun model di dalam sebuah factory, dari `ConfigService`, seperti yang dijelaskan dalam [Konfigurasi async](/ai/overview#konfigurasi-async). Dengan module-module yang ditambahkan tutorial ini, kodenya menjadi:

```typescript
@@filename(src/app.module)
import { createAnthropic } from '@ai-sdk/anthropic';
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AiModule } from '@nestjs/ai';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule, hours, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { ChatModule } from './chat/chat.module.js';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { NotesModule } from './notes/notes.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'notes-assistant',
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
          issuer: 'notes-api',
          audience: 'notes-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    AiModule.forRootAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: async (config: ConfigService<Env, true>) => {
        const modelId = config.get('AI_MODEL', { infer: true });
        const model =
          modelId === 'fake'
            ? // Loaded only when configured: production never imports the testing entry point.
              (await import('./chat/fake-model.js')).createFakeModel()
            : createAnthropic({ apiKey: config.get('ANTHROPIC_API_KEY', { infer: true }) })(modelId);
        return {
          models: {
            default: { model, maxOutputTokens: config.get('AI_MAX_OUTPUT_TOKENS', { infer: true }) },
          },
          defaults: {
            timeout: '30s',
            retry: { attempts: 3 },
            // Model calls per answer: the tools' results each take one more.
            maxSteps: 5,
            // Input and output tokens over all the model calls of one answer.
            budget: { maxTokens: 60_000 },
          },
        };
      },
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
      // Per user, on the chat route: counted by ChatThrottlerGuard, once the user is known.
      {
        name: 'chat',
        ttl: hours(1),
        limit: 30,
        skipIf: (context) => !context.switchToHttp().getRequest().user,
        getTracker: (req) => req.user.id,
      },
    ]),
    UsersModule,
    AuthModule,
    NotesModule,
    ChatModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

- `isGlobal: true` memungkinkan module obrolan menyuntikkan `AiService`.
- `maxOutputTokens` dalam definisi model `default` dikirim bersama setiap panggilan model ke sana. Panggilan model yang mencapainya akan berhenti di sana, dengan alasan selesai `'length'`.
- `defaults` berlaku untuk setiap panggilan. Satu percobaan dapat memakan waktu hingga 30 detik, yang untuk jawaban yang dialirkan secara stream adalah waktu hingga chunk pertamanya. Apa yang ditandai oleh provider dapat di-retry—response 408, 409, 429, dan 5xx serta koneksi yang gagal—mendapat tiga percobaan dengan backoff (lihat [Retry, timeout, dan fallback](/ai/models#retry-timeout-dan-fallback)). `maxSteps` membatasi jumlah panggilan model dalam satu jawaban: setiap putaran hasil tool yang dibaca model menambah satu panggilan lagi. `budget` menghentikan jawaban sebelum panggilan model berikutnya setelah panggilan modelnya menggunakan 60.000 token, input dan output. Anggaran diperiksa sebelum setiap panggilan model, sehingga panggilan terakhir dapat membuat jawaban sedikit melebihi batas (lihat [Penggunaan, biaya, dan anggaran](/ai/models#usage-biaya-dan-budget)).
- Model palsu diimpor hanya ketika `AI_MODEL` bernilai `fake`, sehingga proses produksi tidak pernah memuat `@nestjs/ai/testing`.
- Definisi `chat` dari throttler dijelaskan di [Batasi setiap pengguna](/tutorials/ai-chat-backend#membatasi-setiap-pengguna), dan `ChatModule` dijelaskan di bagian-bagian sebelumnya.

Konfigurasi yang tidak dapat berjalan akan menghentikan aplikasi sebelum melayani request:

```bash
$ NODE_ENV=production AI_MODEL=fake npm run start
ERROR [ExceptionHandler] Error: Config validation error: AI_MODEL: The fake model is for development and tests
$ AI_MODEL=claude-opus-5-5 npm run start
ERROR [ExceptionHandler] Error: Config validation error: ANTHROPIC_API_KEY: Required for the model claude-opus-5-5
```

##### Mengembangkan tanpa API key

`FakeModel` menjawab setiap panggilan dengan skrip yang Anda tentukan, dan mencatat panggilan yang diterimanya (lihat [Model palsu](/ai/testing#the-fake-model)). Ini adalah model bahasa yang sebenarnya bagi AI SDK, sehingga dengannya aplikasi berjalan seperti saat menggunakan provider: panggilan tool dari model menjalankan tool yang sebenarnya, sebagai pengguna yang sudah masuk, dan jawabannya di-stream dalam potongan seukuran kata. Yang satu ini mencari catatan untuk kata terakhir dari pertanyaan, lalu menyebutkan catatan yang ditemukannya:

```typescript
@@filename(src/chat/fake-model)
import { FakeModel } from '@nestjs/ai/testing';

/**
 * A scripted model, for development without an API key: it searches the notes for the last word
 * of the question, with the real search-notes tool, then streams the titles it found.
 */
export function createFakeModel() {
  return new FakeModel((call) => {
    if (call.toolResults.length === 0) {
      const words = call.lastUserMessage?.match(/[\p{L}\p{N}]+/gu) ?? ['note'];
      return { toolCalls: [{ name: 'search-notes', input: { query: words[words.length - 1] } }] };
    }
    const found = call.toolResults[0].output;
    if (!Array.isArray(found)) {
      return `The search failed: ${String(found)}`;
    }
    const titles = found.map((note: { title: string }) => `"${note.title}"`).join(', ');
    const text = found.length === 0 ? 'None of your notes mention that.' : `Your notes mention it in ${titles}.`;
    return { text, chunkDelay: 40 };
  });
}
```

Dengan begitu, server pengembangan, frontend, dan pengujian tidak memerlukan API key, serta tidak membutuhkan biaya.

#### Menyimpan percakapan

Browser dapat mengirimkan seluruh percakapan pada setiap pesan, seperti yang dilakukan [route chat](/ai/agents#streaming-ke-browser) pada bab AI. Klien kemudian akan menentukan apa yang dibaca oleh model, termasuk hasil tool, dan bisa saja mengarangnya. Di sini, server menyimpan setiap percakapan, dan klien hanya mengirimkan pesan barunya.

Dua tabel ditambahkan ke schema tutorial JWT, yang memerlukan `bigint` dan `integer` dalam impornya:

```typescript
@@filename(src/database/schema)
import type { ModelMessage } from 'ai';
import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
// ...

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    // Set while an answer is being written: one answer at a time per conversation.
    answeringUntil: at('answering_until'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (table) => [index('conversations_owner_id_updated_at_idx').on(table.ownerId, table.updatedAt)],
);

export const messages = pgTable(
  'messages',
  {
    // Increasing, so the messages of a turn keep the order they were inserted in.
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    // A message as the model reads it: the user's text, the model's answer and tool calls, or the tools' results.
    content: jsonb('content').$type<ModelMessage>().notNull(),
    // An estimate of its size in tokens, which the history is trimmed by.
    tokens: integer('tokens').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('messages_conversation_id_id_idx').on(table.conversationId, table.id)],
);

// ...

export type Note = typeof notes.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
```

- **Sebuah pesan disimpan persis seperti yang dibaca model**: berupa `ModelMessage` dari AI SDK, dalam `jsonb`. Itu mencakup pertanyaan pengguna, jawaban dan panggilan tool dari model, serta hasil tool, sehingga mengirim riwayat cukup dengan membaca kembali baris-baris tersebut.
- **`id` adalah kolom identity.** Pesan-pesan dalam satu giliran dimasukkan oleh satu pernyataan, sehingga mereka berbagi nilai `created_at`; id mereka menjaganya tetap berurutan.
- **`tokens` adalah perkiraan ukuran setiap pesan**, sekitar empat karakter per token, yang dijumlahkan oleh anggaran riwayat. Jumlah pastinya berasal dari provider dan berbeda-beda menurut model; anggaran tersebut menyisakan ruang untuk perbedaannya.
- **`answering_until` diatur saat jawaban sedang ditulis**, sehingga sebuah percakapan hanya menjawab satu pesan pada satu waktu.

Buat migration dan terapkan (lihat [Migration](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=chat
$ npx drizzle-kit migrate
```

Isi request:

```typescript
@@filename(src/chat/chat.schemas)
import { z } from 'zod';

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(200).default('New conversation'),
});
export type CreateConversationDto = z.infer<typeof createConversationSchema>;

export const sendMessageSchema = z.object({
  text: z.string().trim().min(1).max(4_000),
});
export type SendMessageDto = z.infer<typeof sendMessageSchema>;
```

`ConversationsService` membaca dan menulis percakapan, selalu menyertakan pemiliknya dalam pernyataan, seperti yang dilakukan `NotesService` untuk catatan:

```typescript
@@filename(src/chat/conversations.service)
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { ModelMessage } from 'ai';
import { and, asc, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { conversations, messages, type Conversation } from '../database/schema.js';

/** The most an answer may take, tools included: then its call is aborted, and the conversation freed. */
export const ANSWER_TIMEOUT_MS = 120_000;
/** A claim outlives its answer, so only a process that died mid-answer leaves one behind. */
const CLAIM_SECONDS = ANSWER_TIMEOUT_MS / 1000 + 30;
/** The history sent to the model, at most, in estimated tokens. */
const HISTORY_BUDGET = 8_000;

/** About four characters per token, for English text and JSON: an estimate, not the model's count. */
const estimateTokens = (message: ModelMessage) => Math.ceil(JSON.stringify(message.content).length / 4);

@Injectable()
export class ConversationsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async create(ownerId: string, title: string): Promise<Conversation> {
    const [conversation] = await this.db.insert(conversations).values({ ownerId, title }).returning();
    return conversation;
  }

  findAll(ownerId: string): Promise<Conversation[]> {
    return this.db
      .select()
      .from(conversations)
      .where(eq(conversations.ownerId, ownerId))
      .orderBy(desc(conversations.updatedAt))
      .limit(100);
  }

  async findOne(ownerId: string, id: string) {
    const [conversation] = await this.db.select().from(conversations).where(this.owned(ownerId, id));
    if (!conversation) {
      notFound();
    }
    const rows = await this.db
      .select({ content: messages.content, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.id));
    return { ...conversation, messages: rows.map(({ content, createdAt }) => ({ ...content, createdAt })) };
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const deleted = await this.db
      .delete(conversations)
      .where(this.owned(ownerId, id))
      .returning({ id: conversations.id });
    if (deleted.length === 0) {
      notFound();
    }
  }

  /** Marks the conversation as answering, or throws: 404 if it isn't the owner's, 409 while another answer runs. */
  async claim(ownerId: string, id: string): Promise<void> {
    // One conditional statement: of two messages sent at once, one claims the conversation.
    const claimed = await this.db
      .update(conversations)
      .set({ answeringUntil: sql`now() + make_interval(secs => ${CLAIM_SECONDS})` })
      .where(
        and(
          this.owned(ownerId, id),
          // A claim past its time was left by a process that died mid-answer.
          or(isNull(conversations.answeringUntil), lt(conversations.answeringUntil, sql`now()`)),
        ),
      )
      .returning({ id: conversations.id });
    if (claimed.length === 0) {
      const [exists] = await this.db.select({ id: conversations.id }).from(conversations).where(this.owned(ownerId, id));
      if (!exists) {
        notFound();
      }
      throw new ConflictException('The assistant is still answering in this conversation');
    }
  }

  /** The latest messages that fit the budget, starting at a question of the user. */
  async history(id: string): Promise<ModelMessage[]> {
    const rows = await this.db
      .select({ content: messages.content, tokens: messages.tokens })
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(desc(messages.id))
      .limit(200);
    const kept: ModelMessage[] = [];
    let total = 0;
    for (const { content, tokens } of rows) {
      if (total + tokens > HISTORY_BUDGET) {
        break;
      }
      total += tokens;
      kept.push(content);
    }
    // Cut at a user message: a tool result whose tool call was trimmed away is refused by providers.
    while (kept.length > 0 && kept[kept.length - 1].role !== 'user') {
      kept.pop();
    }
    return kept.reverse();
  }

  /** Saves a whole turn, the question and everything the call added, and frees the conversation. */
  async saveTurn(id: string, turn: ModelMessage[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      // One statement for the turn: its messages are stored together, in order, or not at all.
      await tx
        .insert(messages)
        .values(turn.map((content) => ({ conversationId: id, content, tokens: estimateTokens(content) })));
      await tx
        .update(conversations)
        .set({ answeringUntil: null, updatedAt: new Date() })
        .where(eq(conversations.id, id));
    });
  }

  /** Frees the conversation after an answer that failed or was cancelled. Nothing of the turn is kept. */
  async release(id: string): Promise<void> {
    await this.db.update(conversations).set({ answeringUntil: null }).where(eq(conversations.id, id));
  }

  private owned(ownerId: string, id: string) {
    return and(eq(conversations.id, id), eq(conversations.ownerId, ownerId));
  }
}

function notFound(): never {
  throw new NotFoundException('Conversation not found');
}
```

- **`claim()` adalah satu `UPDATE` bersyarat.** Tombol kirim yang diklik dua kali, atau tab kedua, mengirimkan dua pesan ke satu percakapan pada saat yang sama. Keduanya akan membaca riwayat yang sama, keduanya akan memulai panggilan model berbayar, dan jawaban kedua tidak akan mengetahui jawaban pertama. PostgreSQL mengunci baris saat memperbaruinya, sehingga dari dua klaim pada saat yang sama, klaim kedua menunggu yang pertama, lalu mendapati `answering_until` sudah diatur, tidak mengubah apa pun, dan menjawab 409. Sebuah jawaban dibatalkan setelah `ANSWER_TIMEOUT_MS`, seperti yang ditunjukkan bagian berikutnya, dan sebuah klaim berlangsung 30 detik lebih lama, sehingga klaim yang melewati batas waktunya pasti ditinggalkan oleh proses yang mati di tengah jawaban, lalu diambil alih. Sebuah [pengujian](/tutorials/ai-chat-backend#uji) mengirim sepuluh pesan sekaligus; klaim yang membaca baris, memeriksanya di JavaScript, lalu menulisnya membiarkan lima atau enam di antaranya lolos pada setiap pengujian.
- **`history()` menelusuri mundur dari pesan terbaru** hingga anggaran habis, lalu membuang pesan dari ujung terlama hingga riwayat dimulai dengan sebuah pertanyaan. Riwayat yang dimulai dengan hasil tool, yang panggilan tool-nya terpotong oleh anggaran, akan ditolak oleh provider.
- **`saveTurn()` memasukkan seluruh giliran dengan satu pernyataan**, dan membebaskan percakapan dalam transaksi yang sama. Satu giliran disimpan secara lengkap atau tidak sama sekali, sehingga riwayat tidak pernah menyimpan pertanyaan tanpa jawabannya, atau panggilan tool tanpa hasilnya.

#### Memberi model tool

Fungsi agent adalah method dari salah satu provider Anda yang dapat dipanggil oleh model, dengan argumen yang diisinya sendiri (lihat [Tool](/ai/tools)). Asisten mendapatkan tiga fungsi, di atas `NotesService`, yang membutuhkan pencarian untuk yang pertama:

```typescript
@@filename(src/notes/notes.service)
import { and, desc, eq, ilike, or } from 'drizzle-orm';
// ...

@Injectable()
export class NotesService {
  // ...

  /** The owner's notes whose title or body contains `query`, newest first. */
  search(ownerId: string, query: string, limit = 10): Promise<Note[]> {
    const pattern = `%${escapeLike(query)}%`;
    return this.db
      .select()
      .from(notes)
      .where(and(eq(notes.ownerId, ownerId), or(ilike(notes.title, pattern), ilike(notes.body, pattern))))
      .orderBy(desc(notes.updatedAt), desc(notes.id))
      .limit(limit);
  }

  // ...
}

// ...

/** `%` and `_` in the search are literal characters, not wildcards. */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);
```

Model memilih tool berdasarkan nama dan deskripsinya, serta mengisi argumen dari teks `.describe()`-nya:

```typescript
@@filename(src/notes/notes.tools)
import { Injectable } from '@nestjs/common';
import { AgentFunction, type AgentFunctionContext } from '@nestjs/ai';
import { CurrentUser } from '@nestjs/authentication';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import type { Note } from '../database/schema.js';
import { createNoteSchema, type CreateNoteDto } from './notes.schemas.js';
import { NotesService } from './notes.service.js';

/** What the model reads about a note: no owner, no internal columns. */
const view = ({ id, title, body, updatedAt }: Note) => ({ id, title, body, updatedAt });

// Global guards run on agent function calls too, and the throttler's would count
// every call of every user as one client: the chat route is limited instead.
@SkipThrottle({ default: true, account: true, chat: true })
@Injectable()
export class NotesTools {
  constructor(private readonly notesService: NotesService) {}

  @AgentFunction({
    name: 'search-notes',
    description: "Search the user's notes for a word or phrase, in titles and bodies. Returns up to 10, newest first.",
    inputSchema: z.object({
      query: z.string().trim().min(1).max(100).describe('A word or phrase to look for, such as "dentist"'),
    }),
  })
  async search({ query }: { query: string }, _ctx: AgentFunctionContext, @CurrentUser('id') userId: string) {
    const found = await this.notesService.search(userId, query);
    return found.map(view);
  }

  @AgentFunction({
    name: 'read-note',
    description: "Read one of the user's notes in full, by its id.",
    inputSchema: z.object({ noteId: z.uuid().describe('The id of a note, from search-notes') }),
  })
  async read({ noteId }: { noteId: string }, _ctx: AgentFunctionContext, @CurrentUser('id') userId: string) {
    // Someone else's note is "Note not found", as on GET /notes/:id.
    return view(await this.notesService.findOne(userId, noteId));
  }

  @AgentFunction({
    name: 'create-note',
    description: 'Save a new note for the user, when they ask you to remember or write something down.',
    inputSchema: createNoteSchema,
  })
  async create(dto: CreateNoteDto, _ctx: AgentFunctionContext, @CurrentUser('id') userId: string) {
    return view(await this.notesService.create(userId, dto));
  }
}
```

Daftarkan tool tersebut di module catatan, di sebelah service yang dipanggilnya:

```typescript
@@filename(src/notes/notes.module)
import { Module } from '@nestjs/common';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';
import { NotesTools } from './notes.tools.js';

@Module({
  controllers: [NotesController],
  providers: [NotesService, NotesTools],
})
export class NotesModule {}
```

- **Pemilik tidak pernah berasal dari model.** Tidak ada input schema yang memiliki id pengguna. `@CurrentUser('id')` membaca pengguna yang dimuat oleh authentication guard untuk request tempat panggilan berjalan (lihat [Dengan @nestjs/authentication dan @nestjs/authorization](/ai/tools#dengan-nestjsauthentication-dan-nestjsauthorization)), dan `NotesService` memasukkannya ke dalam klausa `WHERE` dari setiap pernyataan, seperti halnya untuk route. Apa pun id yang diberikan model, itu hanya menjangkau catatan milik pengguna sendiri: catatan orang lain akan menghasilkan `Note not found`, yang dibaca model sebagai error dari tool. Catatan yang teksnya menyuruh model melakukan sesuatu dapat membuatnya memanggil tool, tetapi tetap hanya sebagai pengguna yang sama.
- **Global guard juga berjalan pada panggilan fungsi agent.** Begitulah cara autentikasi menjangkaunya, dan itu juga alasan mengapa class tersebut melewati ketiga definisi throttler: `ThrottlerGuard` global membaca HTTP request yang tidak dimiliki oleh panggilan tool, dan menghitung setiap panggilan tool dari setiap pengguna sebagai satu klien. Tanpanya, setelah 100 panggilan tool dalam satu menit di semua pengguna, setiap tool akan gagal dengan `ThrottlerException: Too Many Requests`. Sebagai gantinya, route chat dibatasi per pengguna.
- **Model membaca apa yang dikembalikan oleh method**, sebagai JSON. `view()` menghilangkan id pemilik, yang tidak diperlukan oleh model.
- **`create-note` menggunakan kembali schema milik route.** Argumen yang ditolaknya tidak pernah sampai ke method: model diberi tahu apa yang salah, dan dapat mencoba lagi.

`AiModule` menemukan fungsi agent dari setiap module aplikasi, jadi mendaftarkan `NotesTools` sebagai provider di `NotesModule` sudah cukup.

#### Melakukan stream jawaban

`ChatService` mengklaim percakapan, mengirim riwayat dan pertanyaan baru ke model, dan mengembalikan jawaban sebagai stream:

```typescript
@@filename(src/chat/chat.service)
import { Injectable, Logger } from '@nestjs/common';
import { AiModelError, AiService } from '@nestjs/ai';
import type { ModelMessage } from 'ai';
import { NotesTools } from '../notes/notes.tools.js';
import { ANSWER_TIMEOUT_MS, ConversationsService } from './conversations.service.js';

const instructions =
  "You are the assistant of a notes app. Answer from the user's notes: search them before you answer " +
  'a question about them, and say so when nothing matches. Save a note only when the user asks you to. ' +
  'Keep answers short.';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly ai: AiService,
    private readonly conversationsService: ConversationsService,
  ) {}

  /** Streams the answer to `text` as the AI SDK's UI message stream, and saves the turn once it's complete. */
  async answer(userId: string, conversationId: string, text: string, request: unknown): Promise<Response> {
    await this.conversationsService.claim(userId, conversationId);
    try {
      return await this.stream(conversationId, text, request);
    } catch (error) {
      await this.conversationsService.release(conversationId);
      throw error;
    }
  }

  private async stream(conversationId: string, text: string, request: unknown): Promise<Response> {
    const question: ModelMessage = { role: 'user', content: text };
    const history = await this.conversationsService.history(conversationId);
    const answer = this.ai.streamText({
      label: 'chat',
      instructions,
      messages: [...history, question],
      tools: [NotesTools],
      // The agent functions run as the user who sent the request.
      caller: { request },
      abortSignal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });

    // When the call ends, the whole turn is saved; when it fails or is cancelled, none of it is.
    const settled = answer.responseMessages
      .then(
        (added) => this.conversationsService.saveTurn(conversationId, [question, ...added]),
        () => this.conversationsService.release(conversationId),
      )
      .catch((error: unknown) => this.logger.error(`Could not save the turn of ${conversationId}`, error));

    const response = answer.toUIMessageStreamResponse({
      errorText: (error) =>
        error instanceof AiModelError ? 'The assistant is unavailable. Try again in a minute.' : 'Something went wrong.',
    });
    // The stream ends once the turn is saved, so the client's next message finds it in the history.
    const body = response.body!.pipeThrough(new TransformStream({ flush: () => settled }));
    return new Response(body, response);
  }
}
```

- **`streamText()` memulai panggilan dan langsung kembali.** `tools` menawarkan setiap fungsi agent dari `NotesTools` kepada model, dan `caller` meneruskan request, yang merupakan cara fungsi agent mengetahui pengguna.
- **`abortSignal` mengakhiri jawaban yang berjalan lebih lama dari `ANSWER_TIMEOUT_MS`**, termasuk tool. Itulah yang membuat klaim yang lebih lama dari waktu tersebut aman untuk diambil alih.
- **`toUIMessageStreamResponse()` mengembalikan jawaban sebagai `Response` standar web** berupa server-sent events, dalam protokol stream pesan UI milik AI SDK, dengan header `x-accel-buffering: no`, yang memberi tahu nginx agar tidak melakukan buffering. Setelah 15 detik tanpa chunk, seperti saat tool sedang bekerja, ia mengirim komentar `: keep-alive`, agar proxy tidak menutup koneksi karena dianggap idle.
- **Saat panggilan berakhir, giliran disimpan**, dari `responseMessages`. Saat gagal atau dibatalkan, percakapan dibebaskan, dan tidak ada bagian dari giliran tersebut yang disimpan: browser tetap menampilkan pertanyaan, dan dapat mengirimkannya lagi.
- **Stream berakhir setelah itu selesai.** `flush()` pada `TransformStream` menahan akhir stream hingga giliran disimpan. Tanpanya, stream berakhir begitu model selesai, sesaat sebelum penyimpanan, dan klien yang langsung mengirim pesan berikutnya dapat menerima 409, atau riwayat tanpa giliran terakhir.

Handler mengembalikan `Response`, dan Nest mengirimkannya saat model menulisnya (lihat [Response streaming](/http/streaming-responses)). Saat browser ditutup atau berpindah, Nest membatalkan body response tersebut. Pembatalan mengalir melalui `pipeThrough()` ke stream dari `streamText()`, dan membatalkannya akan menghentikan panggilan model serta `signal` dari setiap fungsi agent yang sedang berjalan, sehingga tidak ada yang membayar jawaban yang tidak dibaca siapa pun (lihat [Pemutusan koneksi klien](/http/streaming-responses#pemutusan-koneksi-klien)).

Status response, 200, dikirim saat stream dimulai, sehingga panggilan model yang gagal mencapai browser di dalam stream: berupa chunk `error`, dengan teks yang diberikan oleh `errorText`. `AiModelError` berarti setiap percobaan gagal, karena provider sedang down, tetap kelebihan beban melampaui batas percobaan ulang, atau menolak API key, sehingga pengguna diminta mencoba lagi. Error lainnya, seperti jawaban yang telah menghabiskan anggarannya, mendapatkan pesan yang tidak mengungkapkan apa pun tentang server. Sebaliknya, `pipeUIMessageStreamToResponse()` pada bab AI menunggu chunk pertama, agar exception filter dapat menjawab kegagalan awal dengan status error, tetapi ia mengakhiri response sendiri, sehingga tidak menyisakan tempat untuk menyimpan giliran sebelum berakhir.

Controller:

```typescript
@@filename(src/chat/chat.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { NodeRequest } from '@nestjs/platform-node';
import { z } from 'zod';
import { ChatThrottlerGuard } from './chat-throttler.guard.js';
import {
  createConversationSchema,
  sendMessageSchema,
  type CreateConversationDto,
  type SendMessageDto,
} from './chat.schemas.js';
import { ChatService } from './chat.service.js';
import { ConversationsService } from './conversations.service.js';

const conversationId = { schema: z.uuid() };

@Controller('conversations')
export class ChatController {
  constructor(
    private readonly conversationsService: ConversationsService,
    private readonly chatService: ChatService,
  ) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createConversationSchema }) dto: CreateConversationDto) {
    return this.conversationsService.create(userId, dto.title);
  }

  @Get()
  findAll(@CurrentUser('id') userId: string) {
    return this.conversationsService.findAll(userId);
  }

  @Get(':id')
  findOne(@CurrentUser('id') userId: string, @Param('id', conversationId) id: string) {
    return this.conversationsService.findOne(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser('id') userId: string, @Param('id', conversationId) id: string) {
    return this.conversationsService.remove(userId, id);
  }

  // Answers with a stream of server-sent events, which Nest sends as the model writes them.
  @Post(':id/messages')
  @UseGuards(ChatThrottlerGuard)
  send(
    @CurrentUser('id') userId: string,
    @Param('id', conversationId) id: string,
    @Body({ schema: sendMessageSchema }) { text }: SendMessageDto,
    @Req() request: NodeRequest,
  ) {
    return this.chatService.answer(userId, id, text, request);
  }
}
```

Module chat mendaftarkan controller, serta service yang menyimpan percakapan dan menjalankan agent:

```typescript
@@filename(src/chat/chat.module)
import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { ConversationsService } from './conversations.service.js';

@Module({
  controllers: [ChatController],
  providers: [ConversationsService, ChatService],
})
export class ChatModule {}
```

> info **Petunjuk** Mengembalikan `Response` dari handler memerlukan `@nestjs/core` 12.4.0 atau yang lebih baru. Statusnya selalu mengikuti status `Response` itu sendiri, sehingga route `POST` menjawab 200 alih-alih 201, dan `@HttpCode()` tidak berpengaruh padanya.

##### Di browser

`useChat()` dari `@ai-sdk/react` membaca stream ini seperti ia membaca stream pada bab AI (lihat [Streaming ke browser](/ai/agents#streaming-ke-browser)). Secara default ia mengirim seluruh percakapan. Server ini menyimpan percakapan tersebut, jadi berikan `useChat()` sebuah transport yang hanya mengirim teks pesan baru saja:

```typescript
import { DefaultChatTransport } from 'ai';

const transport = new DefaultChatTransport({
  api: `/conversations/${conversationId}/messages`,
  headers: { Authorization: `Bearer ${accessToken}` },
  // The server keeps the history: send the new message's text alone.
  prepareSendMessagesRequest: ({ messages }) => ({
    body: {
      text: messages
        .at(-1)!
        .parts.filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join(''),
    },
  }),
});
```

Jawaban tiba sebagai satu pesan, yang `parts`-nya menyimpan teksnya, dan panggilan tool-nya sebagai bagian `tool-search-notes`, dengan `input` dan `output`-nya. Untuk menampilkan percakapan sebelumnya, baca dari `GET /conversations/:id`.

#### Membatasi setiap pengguna

Setiap pesan memerlukan panggilan model, jadi batasi jumlah yang dikirim oleh setiap pengguna. Batas per alamat IP, seperti yang ada pada route masuk, akan membagi satu jatah di antara semua orang di balik alamat kantor, dan memungkinkan satu pengguna menghabiskannya. [Definisi throttler](/security/rate-limiting#beberapa-definisi-throttler) `chat` di `AppModule` menghitung per pengguna, 30 pesan per jam, dengan id pengguna sebagai pelacaknya.

`ThrottlerGuard` global berjalan sebelum authentication guard, yang memungkinkannya menghitung request dengan token tebakan, tetapi ini berarti pengguna belum diketahui saat ia berjalan. Jadi ia melewati `chat`, yang `skipIf`-nya tidak menemukan pengguna, dan guard yang terikat pada route chat menghitungnya, setelah autentikasi:

```typescript
@@filename(src/chat/chat-throttler.guard)
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';

/**
 * Counts the `chat` limit per signed-in user. Bound to the chat route, it runs after the global
 * guards, authentication's included, so the user is known; the global throttler guard skips
 * `chat` (it runs before authentication), and this one counts nothing else.
 */
@Injectable()
export class ChatThrottlerGuard extends ThrottlerGuard {
  protected async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    return requestProps.throttler.name === 'chat' ? super.handleRequest(requestProps) : true;
  }
}
```

`@UseGuards(ChatThrottlerGuard)` pada route berjalan setelah global guard. Guard tersebut hanya menghitung `chat`, karena global guard sudah menghitung definisi lainnya. Pesan ke-31 dalam satu jam mendapatkan 429, yang header `Retry-After-chat`-nya berisi jumlah detik hingga pengguna dapat mengirim lagi, dan pengguna lain tidak terpengaruh.

Dengan batas dan anggaran tersebut, hal ini membatasi apa yang dapat dihabiskan satu pengguna dalam satu jam: 30 jawaban, masing-masing maksimal lima panggilan model dengan maksimal 1.000 token output, dan tidak ada yang memulai panggilan model setelah menggunakan 60.000 token.

> info **Petunjuk** Throttler menghitung di memori secara default, sehingga setiap instance API mengizinkan 30 pesan per jamnya sendiri. Dengan lebih dari satu instance, gunakan [storage](/security/rate-limiting#penyimpanan) bersama.

#### Mencobanya

Jalankan aplikasi dengan `AI_MODEL=fake` di `.env`. Jawaban di bawah ini berasal dari model palsu, dan panggilan tool-nya adalah yang di-skrip; selebihnya berasal dari aplikasi:

```bash
$ npm run start
```

Daftar, dan tulis beberapa catatan (token dan body response dipersingkat di sini dan di bawahnya):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ curl localhost:3000/notes -H "$ADA" --json '{"title":"Buy milk","body":"Oat milk, 2 litres"}'
$ curl localhost:3000/notes -H "$ADA" --json '{"title":"Dentist on Tuesday","body":"9:00, and ask about the milk teeth"}'
$ curl localhost:3000/notes -H "$ADA" --json '{"title":"Book club","body":"Finish chapter 3"}'
```

Mulai percakapan, dan tanyakan sesuatu. `-N` menonaktifkan buffering curl, sehingga event muncul saat server mengirimkannya: panggilan tool, hasil yang dikembalikan tool, lalu jawaban, satu kata setiap kali:

```bash
$ curl localhost:3000/conversations -H "$ADA" --json '{"title":"Errands"}'
{"id":"a399d467-1c20-4927-9361-365e90dee98a","ownerId":"861e2960-fd51-4e00-aa97-6fa35d805417","title":"Errands","answeringUntil":null,"createdAt":"2026-11-19T22:14:15.991Z","updatedAt":"2026-11-19T22:14:15.991Z"}
$ curl -N -i localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a/messages -H "$ADA" --json '{"text":"What did I write about milk?"}'
HTTP/1.1 200 OK
X-RateLimit-Limit-chat: 30
X-RateLimit-Remaining-chat: 29
content-type: text/event-stream; charset=utf-8
x-accel-buffering: no
x-vercel-ai-ui-message-stream: v1

data: {"type":"start"}

data: {"type":"start-step"}

data: {"type":"tool-input-available","toolCallId":"call-1","toolName":"search-notes","input":{"query":"milk"}}

data: {"type":"tool-output-available","toolCallId":"call-1","output":[{"id":"def5fe96-8183-4db4-aa7e-e37a6a95dcc0","title":"Dentist on Tuesday","body":"9:00, and ask about the milk teeth","updatedAt":"2026-11-19T22:14:15.960Z"},{"id":"9e1ac526-c3b4-46b1-8941-fef441506ddc","title":"Buy milk","body":"Oat milk, 2 litres","updatedAt":"2026-11-19T22:14:15.942Z"}]}

data: {"type":"finish-step"}

data: {"type":"start-step"}

data: {"type":"text-start","id":"text-0"}

data: {"type":"text-delta","id":"text-0","delta":"Your "}

data: {"type":"text-delta","id":"text-0","delta":"notes "}

data: {"type":"text-delta","id":"text-0","delta":"mention "}

...

data: {"type":"text-delta","id":"text-0","delta":"milk\"."}

data: {"type":"text-end","id":"text-0"}

data: {"type":"finish-step"}

data: {"type":"finish","finishReason":"stop"}

data: [DONE]
```

Pencarian menemukan dua catatan yang menyebutkan milk, di judul atau isi, dan mengabaikan yang ketiga. Dua pesan yang dikirim ke satu percakapan pada saat yang sama, di sini dari dua perintah curl yang dijalankan bersamaan, mendapatkan satu jawaban dan satu 409:

```bash
$ curl localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a/messages -H "$ADA" --json '{"text":"And the book club?"}'
{"message":"The assistant is still answering in this conversation","error":"Conflict","statusCode":409}
```

Setiap pesan yang terjawab disimpan sebagai satu giliran: pertanyaan, panggilan tool, hasil tool, dan jawaban, secara berurutan:

```bash
$ curl localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a -H "$ADA"
{"id":"a399d467-...","title":"Errands","answeringUntil":null,...,"messages":[{"role":"user","content":"What did I write about milk?","createdAt":"2026-11-19T22:14:16.753Z"},{"role":"assistant","content":[{"type":"tool-call","input":{"query":"milk"},"toolName":"search-notes","toolCallId":"call-1"}],...},{"role":"tool","content":[{"type":"tool-result","output":{"type":"json","value":[...]},"toolName":"search-notes","toolCallId":"call-1"}],...},{"role":"assistant","content":[{"text":"Your notes mention it in \"Dentist on Tuesday\", \"Buy milk\".","type":"text"}],...},{"role":"user","content":"And the book club?",...},...]}
```

Pengguna lain mendapatkan 404 untuk percakapan Ada, baik untuk membacanya maupun untuk mengirim pesan ke sana:

```bash
$ BOB="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ curl localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a/messages -H "$BOB" --json '{"text":"Hi"}'
{"message":"Conversation not found","error":"Not Found","statusCode":404}
```

Setelah 30 pesan dalam satu jam, pesan Ada berikutnya mendapatkan 429. Menghapus percakapan akan menghapus pesan-pesannya:

```bash
$ curl -i localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a/messages -H "$ADA" --json '{"text":"One more about milk?"}'
HTTP/1.1 429 Too Many Requests
Retry-After-chat: 3600
{"statusCode":429,"message":"ThrottlerException: Too Many Requests"}
$ curl -X DELETE localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a -H "$ADA"
$ curl localhost:3000/conversations/a399d467-1c20-4927-9361-365e90dee98a -H "$ADA"
{"message":"Conversation not found","error":"Not Found","statusCode":404}
```

#### Uji

Pengujian end-to-end menjalankan `AppModule` yang sebenarnya, dengan `FakeModel` menggantikan model yang dikonfigurasi. `overrideModels()` dari `@nestjs/ai/testing` menggantinya berdasarkan nama, dan mempertahankan sisa definisinya: `maxOutputTokens`, timeout, dan percobaan ulang (lihat [Mengganti model dalam pengujian end-to-end](/ai/testing#overriding-models-in-end-to-end-tests)). Fungsi agent berjalan secara nyata, dengan guard-nya, pada server PostgreSQL sungguhan melalui connection pool, di mana dua klaim atas sebuah percakapan benar-benar saling berebut. Dan aplikasi mendengarkan pada sebuah port, karena pengujian membaca jawaban saat di-stream, lalu memutus koneksi di tengah jawaban—hal yang tidak dapat dilakukan oleh `app.inject()`, yang mengembalikan seluruh response sekaligus.

Konfigurasi pengujian menetapkan `AI_MODEL` ke `fake`, sehingga pengujian juga tidak memerlukan API key:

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
      // The tests put fake models in place of this one: no API key needed.
      AI_MODEL: 'fake',
    },
  },
});
```

Pengujian mendaftarkan pengguna, membuat skrip jawaban untuk model palsu, serta memeriksa tool, stream, pembatalan, batas riwayat, dan limit:

```typescript
@@filename(test/chat.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { conversations } from '../src/database/schema.js';

// A real PostgreSQL with a pool, so two messages sent at once really race.
const url = process.env.TEST_DATABASE_URL;

type Chunk = { type: string; [key: string]: any };

describe.skipIf(!url)('Chat API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 10 }) });
  const model = new FakeModel();
  let app: NestNodeApplication;
  let baseUrl: string;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, refresh_tokens CASCADE`);
    const moduleRef = await overrideModels(Test.createTestingModule({ imports: [AppModule] }), { default: model })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    // A real server: the tests read the answer chunk by chunk, and hang up mid-answer.
    await app.listen(0);
    baseUrl = await app.getUrl();
  });

  afterAll(() => app.close()); // closes the pool too

  let clients = 0;

  /** Signs a user up, with a note, and returns the headers that authenticate as them. */
  async function signUp(email: string, note = { title: 'Buy milk', body: 'Oat milk, 2 litres' }) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      // Sign-up is rate-limited per IP address: each user signs up from their own.
      remoteAddress: `10.0.0.${++clients}`,
    });
    const headers = { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
    const created = await app.inject({ method: 'POST', url: '/notes', headers, payload: note });
    return { headers, noteId: created.json<{ id: string }>().id };
  }

  async function startConversation(headers: Record<string, string>) {
    const res = await app.inject({ method: 'POST', url: '/conversations', headers, payload: {} });
    return res.json<{ id: string }>().id;
  }

  function send(headers: Record<string, string>, conversationId: string, text: string, signal?: AbortSignal) {
    return fetch(`${baseUrl}/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    });
  }

  /** The server-sent events of a response, as UI message chunks, read as they arrive. */
  async function* events(response: Response): AsyncGenerator<Chunk> {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const bytes of response.body!) {
      buffer += decoder.decode(bytes, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (event.startsWith('data: {')) {
          yield JSON.parse(event.slice('data: '.length));
        }
      }
    }
  }

  async function readAll(response: Response) {
    const chunks: Chunk[] = [];
    for await (const chunk of events(response)) {
      chunks.push(chunk);
    }
    return chunks;
  }

  const textOf = (chunks: Chunk[]) =>
    chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.delta)
      .join('');

  it("answers from the user's own notes, and saves the turn", async () => {
    const ada = await signUp('ada@example.com');
    await signUp('bob@example.com', { title: 'Milk for the cat', body: "Bob's note" });
    const conversationId = await startConversation(ada.headers);
    model.reply({ toolCalls: [{ name: 'search-notes', input: { query: 'milk' } }] }, (call) => {
      const notes = call.toolResults[0].output as Array<{ title: string }>;
      return `You have ${notes.length} note: ${notes[0].title}.`;
    });

    const response = await send(ada.headers, conversationId, 'What did I write about milk?');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const chunks = await readAll(response);

    // Bob's note matches too, and the tool never saw it.
    const output = chunks.find((chunk) => chunk.type === 'tool-output-available')?.output;
    expect(output).toEqual([expect.objectContaining({ title: 'Buy milk' })]);
    expect(textOf(chunks)).toBe('You have 1 note: Buy milk.');
    expect(model.lastCall?.options.maxOutputTokens).toBe(1000);

    // The stream ended once the turn was saved: a message sent right away gets the history.
    model.reply('Anything else?');
    const next = await send(ada.headers, conversationId, 'Thanks!');
    expect(next.status).toBe(200);
    await readAll(next);
    expect(model.lastCall?.options.prompt.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ]);
  });

  it('runs the tools as the signed-in user only', async () => {
    const carol = await signUp('carol@example.com');
    const dave = await signUp('dave@example.com', { title: "Dave's diary", body: 'Private' });
    const conversationId = await startConversation(carol.headers);
    model.reply(
      { toolCalls: [{ name: 'read-note', input: { noteId: dave.noteId } }] },
      { toolCalls: [{ name: 'create-note', input: { title: 'Call mum' } }] },
      'Saved.',
    );

    await readAll(await send(carol.headers, conversationId, `Read note ${dave.noteId}, then remind me to call mum`));

    // Dave's note is as missing as one that doesn't exist.
    expect(model.calls.at(-2)?.toolResults).toEqual([
      expect.objectContaining({ toolName: 'read-note', output: 'Note not found' }),
    ]);
    const notes = await app.inject({ method: 'GET', url: '/notes', headers: carol.headers });
    expect(notes.json().map((note: { title: string }) => note.title)).toEqual(['Call mum', 'Buy milk']);
  });

  it('streams the answer as the model writes it', async () => {
    const { headers } = await signUp('erin@example.com');
    const conversationId = await startConversation(headers);
    model.reply({ text: 'One two three four five', chunkDelay: 100 });

    const arrivals: number[] = [];
    for await (const chunk of events(await send(headers, conversationId, 'Count to five'))) {
      if (chunk.type === 'text-delta') {
        arrivals.push(performance.now());
      }
    }

    expect(arrivals).toHaveLength(5);
    // Each word arrived on its own, about 100 ms after the one before.
    expect(arrivals[4] - arrivals[0]).toBeGreaterThan(300);
  });

  it('aborts the model call when the client goes away', async () => {
    const { headers } = await signUp('frank@example.com');
    const conversationId = await startConversation(headers);
    model.reply({ text: 'A long answer that nobody reads to its end', chunkDelay: 200 });
    const client = new AbortController();

    const response = await send(headers, conversationId, 'Tell me a long story', client.signal);
    for await (const chunk of events(response)) {
      if (chunk.type === 'text-delta') {
        break;
      }
    }
    client.abort(); // the browser tab closes
    await vi.waitFor(() => expect(model.lastCall?.options.abortSignal?.aborted).toBe(true));

    // Nothing of the turn was kept, and the conversation takes the next message.
    await vi.waitFor(async () => {
      const saved = await app.inject({ method: 'GET', url: `/conversations/${conversationId}`, headers });
      expect(saved.json()).toMatchObject({ answeringUntil: null, messages: [] });
    });
    model.reply('Here is a shorter one.');
    const next = await send(headers, conversationId, 'A shorter one, then');
    expect(textOf(await readAll(next))).toBe('Here is a shorter one.');
  });

  it('answers one message at a time per conversation', async () => {
    const { headers } = await signUp('grace@example.com');
    const conversationId = await startConversation(headers);
    // One answer: only one of the messages reaches the model.
    model.reply({ text: 'First', delay: 200 });

    // Open the pool's connections first, so no request waits for one: they all race.
    await Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`)));
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.inject({ method: 'POST', url: `/conversations/${conversationId}/messages`, headers, payload: { text: 'Hi' } }),
      ),
    );

    expect(responses.map((res) => res.statusCode).sort()).toEqual([200, ...Array(9).fill(409)]);

    // A claim left behind by a process that died, past its time, is taken over.
    await db
      .update(conversations)
      .set({ answeringUntil: new Date(Date.now() - 1_000) })
      .where(eq(conversations.id, conversationId));
    model.reply('Back.');
    expect(textOf(await readAll(await send(headers, conversationId, 'Still there?')))).toBe('Back.');
  });

  it('sends the model the latest history that fits the budget, from a question', async () => {
    // Every search returns this note: about 2,500 tokens per turn.
    const { headers } = await signUp('heidi@example.com', { title: 'Long', body: 'x'.repeat(10_000) });
    const conversationId = await startConversation(headers);
    for (let turn = 1; turn <= 4; turn++) {
      model.reply({ toolCalls: [{ name: 'search-notes', input: { query: 'long' } }] }, 'Found it.');
      await readAll(await send(headers, conversationId, `Question ${turn}`));
    }
    model.reply('Done.');

    await readAll(await send(headers, conversationId, 'Question 5'));

    const prompt = model.lastCall!.options.prompt;
    // The first turn didn't fit, and the history starts at a question, never at a tool result.
    expect(prompt[1].role).toBe('user');
    const questions = prompt.filter((message) => message.role === 'user').map((message) => message.content);
    expect(JSON.stringify(questions)).not.toContain('Question 1');
    expect(JSON.stringify(questions)).toContain('Question 2');
  });

  it('retries an overloaded provider, and tells the user when it fails', async () => {
    const { headers } = await signUp('ivan@example.com');
    const conversationId = await startConversation(headers);
    const unavailable = { type: 'error', errorText: 'The assistant is unavailable. Try again in a minute.' };
    // Overloaded, then answers: retried.
    model.reply(providerError(529), 'Back again.');
    expect(textOf(await readAll(await send(headers, conversationId, 'Hello?')))).toBe('Back again.');

    // A revoked API key: not retried, and the stream says so.
    model.reply(providerError(401, { message: 'Invalid API key' }));
    const refused = await send(headers, conversationId, 'Are you there?');
    expect(refused.status).toBe(200);
    expect(await readAll(refused)).toContainEqual(unavailable);

    // A stream that breaks after its first words ends with the same error.
    model.reply({ text: 'Your notes say', streamError: providerError(500) });
    const broken = await readAll(await send(headers, conversationId, 'What do my notes say?'));
    expect(textOf(broken)).toBe('Your notes say');
    expect(broken.at(-1)).toEqual(unavailable);

    // Only the answered turn was kept.
    const saved = await app.inject({ method: 'GET', url: `/conversations/${conversationId}`, headers });
    expect(saved.json()).toMatchObject({ answeringUntil: null });
    expect(saved.json().messages).toHaveLength(2);
  });

  it('limits how many messages each user sends', async () => {
    const { headers } = await signUp('ken@example.com');
    const conversationId = await startConversation(headers);
    model.reply(...Array.from({ length: 30 }, () => 'OK.'));
    for (let i = 0; i < 30; i++) {
      await readAll(await send(headers, conversationId, `Message ${i}`));
    }

    const limited = await send(headers, conversationId, 'One more');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after-chat')).toBeTruthy();

    // Another user isn't limited by Ken's messages.
    const other = await signUp('lena@example.com');
    model.reply('Hi Lena.');
    expect((await send(other.headers, await startConversation(other.headers), 'Hi')).status).toBe(200);
  });
});
```

- **Satu `FakeModel` melayani setiap pengujian**, yang mengantrekan jawaban yang dibutuhkan setiap pengujian dengan `reply()`. Pengujian yang menyisakan jawaban yang tidak terpakai akan menyerahkannya ke pengujian berikutnya, sehingga pengujian race condition hanya mengantrekan satu jawaban: hanya satu dari sepuluh pesannya yang mencapai model.
- **Pengujian race condition membuka koneksi pool terlebih dahulu.** Jika tidak, request pertama mendapatkan koneksi yang sudah dibuka oleh pool, sementara yang lain menunggu koneksi baru, sehingga ia mengklaim percakapan sebelum yang lain tiba. Pengujian lalu memundurkan waktu klaim, sebagaimana proses yang mati akan meninggalkannya, dan pesan berikutnya mengambil alih klaim tersebut.
- **`model.lastCall` adalah apa yang dikirim ke model**: `options.prompt` adalah riwayat dan pertanyaan, sebagaimana provider akan menerimanya, dan `options.maxOutputTokens` adalah batasnya. Kegagalan tool berada di `toolResults` pada pemanggilan berikutnya, sebagaimana model membacanya.
- **`providerError()` adalah error yang dilempar oleh package provider** untuk status HTTP tertentu (lihat [Percobaan ulang, timeout, dan fallback](/ai/testing#retries-timeouts-and-fallback)). Status 401 tidak dicoba ulang, sedangkan 529 dicoba ulang setelah backoff hingga satu detik, sehingga pengujian menunggu selama itu.

Jalankan pengujian tersebut terhadap database tersendiri, satu berkas demi satu berkas, karena keduanya mengosongkan tabel:

```bash
$ docker exec assistant-db psql -U postgres -c "CREATE DATABASE assistant_test"
$ TEST_DATABASE_URL=postgres://postgres:assistant@localhost:5432/assistant_test npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  13 passed (13)
```

Ganti `UPDATE` bersyarat di dalam `claim()` dengan pembacaan, pemeriksaan di JavaScript, dan penulisan, maka "answers one message at a time per conversation" akan gagal: lima atau enam dari sepuluh pesan melewati klaim. Berikan `preventCancel: true` ke `pipeThrough()`, sehingga pembatalan berhenti di wrapper, maka "aborts the model call when the client goes away" akan gagal: pemanggilan model tidak pernah dibatalkan.

#### Daftar periksa produksi

Semua yang ada di [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Khusus untuk asisten:

- **Simpan `ANTHROPIC_API_KEY` di secret store platform Anda**, yang disuntikkan saat runtime, dan tetapkan `NODE_ENV` ke `production`, yang menolak model palsu.
- **Biarkan stream mengalir.** Proxy atau load balancer di depan API harus meneruskan response `text/event-stream` begitu tiba, dan menjaga koneksi tetap terbuka selama jawaban berlangsung. Header `x-accel-buffering` menangani nginx, dan komentar keep-alive menangani idle timeout 15 detik atau lebih. Jangan pasang middleware [kompresi](/http/compression) pada route chat: middleware tersebut melakukan buffering.
- **Bagikan penyimpanan throttler** begitu Anda menjalankan lebih dari satu instance, atau setiap instance akan mengizinkan setiap pengguna mengirim 30 pesan per jam.
- **Ukur biaya yang dikeluarkan setiap pengguna.** Berikan model `pricing`-nya, dan catat event penggunaan setiap pemanggilan per pengguna, dengan `onUsage` pada pemanggilan tersebut (lihat [Penggunaan, biaya, dan anggaran](/ai/models#usage-biaya-dan-budget)).
- **Tentukan berapa lama percakapan disimpan.** Sebuah giliran menyimpan apa yang dikembalikan oleh tool-nya, sehingga catatan yang telah dihapus tetap ada di dalam percakapan yang membacanya, sampai percakapan tersebut ikut dihapus. Hapus percakapan setelah melewati masa retensi, dan saat pengguna memintanya.
- **Batasi tool hanya pada hal yang memang boleh dilakukan pengguna.** Teks di dalam catatan, baik ditulis oleh pengguna maupun ditempel dari mana saja, sampai ke model dan dapat mengarahkannya. Tool berjalan atas nama pengguna, sehingga hal terburuk yang dapat dilakukannya adalah apa yang bisa dilakukan oleh pengguna itu sendiri. Hilangkan tool yang menghancurkan data, atau buat tool tersebut menunggu persetujuan manusia, seperti yang dilakukan [Eksekusi agent yang tahan lama](/ai/agents#run-agent-yang-durable).
- **Berikan pasangan key Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian mencatat setiap pemanggilan ke provider model pada span keluar dalam trace request tersebut, lengkap dengan model, token input, output, dan cached, serta untuk stream, waktu hingga event pertamanya; prompt dan jawaban tidak pernah dikirim ke Observe (lihat [Pemanggilan model](/observability/sdk#pemanggilan-model)). Sebuah [aturan produksi](/observability/production-rules) dapat membatasi berapa banyak pemanggilan model yang dilakukan sebuah request.

#### Langkah berikutnya

- Temukan catatan berdasarkan maknanya, bukan hanya berdasarkan kata-katanya: [Embeddings](/ai/embeddings).
- Sajikan tool yang sama ke klien MCP, seperti asisten desktop: [Melayani klien MCP juga](/ai/tools#melayani-klien-mcp-juga).
- Biarkan agent menunggu persetujuan manusia, bahkan setelah restart: [Eksekusi agent yang tahan lama](/ai/agents#run-agent-yang-durable).
- Uji fungsi agent secara mandiri, serta output terstruktur: [Pengujian](/ai/testing).
- Lihat pemanggilan model dari setiap request di produksi: [Observability](/observability/overview).
