### Mengirim email dan menjalankan background job di Node.js

Kirim email dan jalankan background job di Node.js dengan NestJS dan BullMQ: percobaan ulang, email yang tidak pernah terkirim dua kali, job terjadwal, dan shutdown yang bersih.

Tutorial ini menambahkan fitur email ke API catatan dari tutorial JWT: email selamat datang setelah pendaftaran, dan ringkasan sore berisi catatan yang diubah setiap pengguna pada hari itu, dikirim dari antrean BullMQ sehingga tidak ada request yang menunggu server email. Mengirim satu email hanyalah satu pemanggilan. Mengirimnya dari latar belakang secara andal adalah bagian yang memerlukan kerja keras: job tidak boleh hilang di antara database dan antrean, job yang berjalan dua kali tidak boleh mengirim dua kali, job terjadwal harus berjalan sekali berapa pun jumlah instance API yang ada, dan proses deploy tidak boleh memotong pengiriman di tengah jalan.

Pada akhir tutorial ini, API akan:

- Mengirim email dengan [`@nestjs/mail`](/application/mail): class email yang merender HTML yang telah di-escape, ditulis ke konsol saat pengembangan dan dikirim melalui SMTP saat produksi.
- Mengirim setiap email dari antrean [BullMQ](/application/queues), dengan percobaan ulang dan exponential backoff, serta job yang selesai dihapus sesuai jadwal yang Anda tentukan.
- Menyerahkan email selamat datang dari transaksi pendaftaran ke antrean menggunakan [transactional outbox](/reliability/outbox), sehingga crash atau gangguan Redis tidak dapat menghilangkannya, dan pendaftaran tidak gagal saat Redis sedang tidak aktif.
- Mengirim setiap email sekali saja, meskipun job-nya berjalan dua kali pada saat yang bersamaan.
- Mengantrekan ringkasan sore dengan [`@nestjs/schedule`](/application/task-scheduling), pada satu instance aplikasi saja, dengan [`@nestjs/locks`](/reliability/locks).
- Menyelesaikan email yang sedang dikirim saat deploy menghentikan proses, dan menjalankan worker pada proses terpisah saat Anda membutuhkannya.
- Membuktikan semua itu dalam pengujian terhadap PostgreSQL dan Redis.

Tutorial ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang mengautentikasi pengguna dan menyimpan catatan mereka di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan kembali bagian-bagian tersebut. Tidak ada endpoint baru yang ditambahkan; berikut adalah email yang dibuat, beserta bagian yang menambahkannya:

| Email | Dikirim saat | Bagian |
| --- | --- | --- |
| Selamat datang | `POST /auth/sign-up` melakukan commit | [Menyerahkan email selamat datang ke antrean](/tutorials/background-jobs#menyerahkan-email-selamat-datang-ke-queue) |
| Ringkasan | Setiap sore pukul 18:00 UTC, kepada setiap pengguna yang mengubah catatan hari itu | [Mengirim ringkasan dari satu instance](/tutorials/background-jobs#mengirim-digest-dari-satu-instance) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-background-jobs](https://github.com/nestjs/example-background-jobs), lengkap dengan pengujian dan alur kerja CI-nya.

#### Mulai dari API JWT

Buat proyek, lalu pasang package dari tutorial JWT, ditambah lima package yang ditambahkan oleh tutorial ini: mailer, BullMQ beserta module Nest dan klien Redis-nya, outbox, scheduler, dan locks:

```bash
$ npm i -g @nestjs/cli
$ nest new notes-api --minimal
$ cd notes-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save @nestjs/mail @nestjs/bullmq bullmq ioredis @nestjs/outbox @nestjs/schedule @nestjs/locks
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas berikut dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#uji-aplikasi) apa adanya:

- `src/main.ts` dan `drizzle.config.ts`
- semua berkas di bawah `src/auth/`, `src/users/`, `src/notes/`, dan `src/health/`, serta `src/database/schema.ts`
- `test/refresh-token.store.e2e-spec.ts`

Jangan sertakan folder `drizzle/` dari tutorial JWT, karena langkah berikutnya akan mengubah schema dan menghasilkan satu migrasi untuk semuanya, serta jangan sertakan `test/notes.e2e-spec.ts`, yang menjalankan aplikasi pada PGlite: mulai sekarang aplikasi juga memerlukan Redis, dan pengujian di akhir tutorial ini menjalankannya terhadap kedua server tersebut. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

BullMQ menyimpan job-nya di [Redis](https://redis.io). Jalankan satu container Redis di samping container PostgreSQL dari tutorial JWT:

```bash
$ docker run -d --name notes-redis -p 6379:6379 redis:7
```

Tambahkan URL-nya ke `.env`, di samping `DATABASE_URL` dan `JWT_SECRET`:

```bash
REDIS_URL=redis://localhost:6379
```

Schema konfigurasi mendapatkan tambahan URL Redis dan pengaturan email. `SMTP_URL` yang hilang akan menghentikan aplikasi saat startup ketika diperlukan, alih-alih menggagalkan email pertama:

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
    // The queue's jobs and the locks. A database number in the path: redis://host:6379/1
    REDIS_URL: z.url(),
    // `log` writes each mail to the console instead of sending it.
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    SMTP_URL: z.url().optional(),
    MAIL_FROM: z.string().default('Notes <notes@example.com>'),
  })
  .refine((env) => env.MAIL_TRANSPORT !== 'smtp' || env.SMTP_URL, {
    message: 'SMTP_URL is required when MAIL_TRANSPORT is "smtp"',
    path: ['SMTP_URL'],
  });

export type Env = z.infer<typeof envSchema>;
```

Satu tabel ditambahkan ke schema, setelah `notes`. Setiap baris adalah email yang dikirim oleh worker, dengan kunci berdasarkan apa yang membuatnya unik, dan bagian-bagian berikutnya menjelaskan kolom-kolomnya:

```typescript
@@filename(src/database/schema)
// ...

// One row per email the workers send, keyed by what makes it unique:
// `welcome-<user id>`, or `digest-<user id>-<day>`.
export const sentEmails = pgTable('sent_emails', {
  key: text('key').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  // When a worker took the email on; another one may take it over 5 minutes later.
  claimedAt: at('claimed_at').notNull().defaultNow(),
  // Null until the mail server accepted it.
  sentAt: at('sent_at'),
});
```

Buat migrasi dan terapkan, seperti pada tutorial JWT:

```bash
$ npx drizzle-kit generate --name=notes
$ npx drizzle-kit migrate
```

Root module mendaftarkan semua yang ditambahkan oleh tutorial ini. Setiap bagian dijelaskan di bagian yang menggunakannya:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { BullModule } from '@nestjs/bullmq';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { LocksModule } from '@nestjs/locks';
import { MailModule } from '@nestjs/mail';
import { createObserveModule } from '@nestjs/observe';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { EmailsModule } from './emails/emails.module.js';
import { mailTransport } from './emails/mail-transport.js';
import { HealthModule } from './health/health.module.js';
import { NotesModule } from './notes/notes.module.js';
import { RedisLockStore } from './redis/redis-lock.store.js';
import { RedisModule } from './redis/redis.module.js';
import { UsersModule } from './users/users.module.js';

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
    MailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        transport: mailTransport(config.get('MAIL_TRANSPORT', { infer: true }), config.get('SMTP_URL', { infer: true })),
        from: config.get('MAIL_FROM', { infer: true }),
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: { url: config.get('REDIS_URL', { infer: true }) },
      }),
    }),
    OutboxModule.forRoot(),
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
    RedisModule,
    UsersModule,
    AuthModule,
    NotesModule,
    EmailsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    {
      // The outbox's messages, in the application's database, in a schema of their own (nest_outbox).
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: NodePgDatabase, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
    // The locks of @OnOneInstance(), in Redis.
    RedisLockStore,
  ],
})
export class AppModule {}
```

- `MailModule` mengirim email ([Menulis email](/tutorials/background-jobs#menulis-email)).
- `BullModule.forRootAsync()` menghubungkan BullMQ ke Redis, dari `REDIS_URL`. Nomor database di dalam path URL, seperti `redis://localhost:6379/1`, menjaga job tetap terpisah dari data lain di server tersebut.
- `OutboxModule` dan `PostgresOutboxStore` membawa email selamat datang dari transaksi pendaftaran ke antrean ([Menyerahkan email selamat datang ke antrean](/tutorials/background-jobs#menyerahkan-email-selamat-datang-ke-queue)).
- `ScheduleModule`, `LocksModule`, `RedisModule`, dan `RedisLockStore` menjalankan ringkasan pada satu instance ([Mengirim ringkasan dari satu instance](/tutorials/background-jobs#mengirim-digest-dari-satu-instance)).

#### Menulis email

`MailModule` menerima sebuah **transport**, yaitu cara email keluar dari aplikasi, serta pengirim bawaan. Pilih transport dari environment, sehingga build yang sama dapat berjalan di mana saja:

```typescript
@@filename(src/emails/mail-transport)
import { LogMailTransport, SmtpTransport, type MailTransport } from '@nestjs/mail';

/** `log` in development: every mail goes to the console. `smtp` in production. */
export function mailTransport(kind: 'log' | 'smtp', smtpUrl?: string): MailTransport {
  return kind === 'smtp'
    ? new SmtpTransport({ url: smtpUrl!, pool: true }) // smtp://user:password@smtp.example.com:587
    : new LogMailTransport();
}
```

`LogMailTransport` menulis setiap email ke konsol, dengan penerima dan subjek pada level `log` serta teks pada level `debug`, tanpa mengirim apa pun—hal inilah yang Anda inginkan saat mengembangkan aplikasi. `SmtpTransport` berkomunikasi langsung melalui SMTP, mensyaratkan STARTTLS pada port 587, dan dengan `pool: true` akan menggunakan kembali koneksinya. [Kirim di produksi](/application/mail#mengirim-di-lingkungan-produksi) membahas opsi-opsinya serta transport dari penyedia HTTP (Resend, Postmark, SendGrid, SES), yang masing-masing dapat menggantikan posisinya di sini.

Sebuah email adalah sebuah **mail class**: provider yang `render()`-nya mengubah data bertipe menjadi subjek dan isi email. Email selamat datang menerima data pengguna:

```typescript
@@filename(src/emails/welcome.mail)
import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';
import type { User } from '../users/user.js';

@Injectable()
export class WelcomeMail implements Mailable<User> {
  render(user: User) {
    return {
      subject: 'Welcome to Notes',
      // `html` escapes every value it inserts.
      html: html`
        <p>Hi ${user.email},</p>
        <p>your account is ready. On the days you change notes, we'll send you a digest of them in the evening.</p>
      `,
    };
  }
}
```

Ringkasan (digest) menerima tanggal hari tersebut dan judul catatan yang diubah pada hari itu:

```typescript
@@filename(src/emails/digest.mail)
import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';

export interface Digest {
  /** The UTC day, as YYYY-MM-DD. */
  day: string;
  titles: string[];
}

@Injectable()
export class DigestMail implements Mailable<Digest> {
  render({ day, titles }: Digest) {
    return {
      subject: `Your notes on ${day}`,
      // Titles are user input: `html` escapes them, so a title can't inject markup.
      html: html`
        <p>You changed ${titles.length} ${titles.length === 1 ? 'note' : 'notes'} today:</p>
        <ul>
          ${titles.map((title) => html`<li>${title}</li>`)}
        </ul>
      `,
    };
  }
}
```

Tagged template `html` meng-escape setiap nilai yang disisipkan, sehingga catatan berjudul `<script>` sampai di email sebagai `&lt;script&gt;`, dan array berisi template `html` bersarang, seperti item daftar, disisipkan apa adanya. Mailer membentuk bagian teks biasa (plain-text) dari HTML tersebut. Email yang lebih panjang dapat disimpan dalam file template, lalu dirender oleh `FileTemplateEngine` dalam sebuah layout yang digunakan bersama oleh setiap email: lihat [Menulis email konfirmasi pesanan](/application/mail#menulis-email-konfirmasi-pesanan).

#### Mengantrekan email

Server email membutuhkan ratusan milidetik untuk menerima pesan, terkadang beberapa detik, dan terkadang sedang tidak aktif. Semua itu tidak boleh terjadi di dalam sebuah request. Sebagai gantinya, API menambahkan sebuah **job** ke dalam queue, lalu sebuah **worker** mengirim email di latar belakang dan mencoba ulang jika server gagal.

Producer-nya adalah sebuah provider kecil. Setiap job membawa id, bukan alamat email, sehingga worker membaca data pengguna saat dijalankan dan selalu mengirim ke alamat yang terkini:

```typescript
@@filename(src/emails/email.jobs)
import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { JobsOptions, Queue } from 'bullmq';

export const EMAILS_QUEUE = 'emails';

// What each kind of job carries: ids, not the user's email address, which may change before the job runs.
export interface WelcomeJob {
  userId: string;
}
export interface DigestJob {
  userId: string;
  /** The UTC day, as YYYY-MM-DD. */
  day: string;
}

/** What makes an email unique: its job id, its row in `sent_emails`, and its idempotency key. */
export const welcomeKey = (userId: string) => `welcome-${userId}`;
export const digestKey = (userId: string, day: string) => `digest-${userId}-${day}`;

const jobOptions = {
  // 10 attempts, 2 s apart and doubling: the last one runs about 17 minutes after the first.
  attempts: 10,
  backoff: { type: 'exponential', delay: 2_000 },
  // Finished jobs stay for inspection, for a day if they completed and a week if they failed.
  // Without these, Redis keeps every job forever.
  removeOnComplete: { age: 24 * 3600, count: 10_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
} satisfies JobsOptions;

@Injectable()
export class EmailJobs {
  constructor(@InjectQueue(EMAILS_QUEUE) private readonly queue: Queue) {}

  async welcome(userId: string): Promise<void> {
    const data: WelcomeJob = { userId };
    // A job whose id exists already isn't added again.
    await this.queue.add('welcome', data, { ...jobOptions, jobId: welcomeKey(userId) });
  }

  async digests(day: string, userIds: string[]): Promise<void> {
    await this.queue.addBulk(
      userIds.map((userId) => ({
        name: 'digest',
        data: { userId, day } satisfies DigestJob,
        opts: { ...jobOptions, jobId: digestKey(userId, day) },
      })),
    );
  }
}
```

- **`attempts` dan `backoff`.** Sebuah job gagal saat worker melempar error, dan BullMQ menjalankannya kembali setelah jeda backoff: 2 detik, lalu 4, 8, dan seterusnya, sepuluh kali percobaan selama sekitar 17 menit. Sesuaikan dengan gangguan yang Anda perkirakan dari penyedia email Anda. Setelah percobaan terakhir, job berpindah ke set gagal (failed set).
- **`removeOnComplete` dan `removeOnFail`.** Secara bawaan, BullMQ menyimpan setiap job yang selesai di Redis selamanya. Di sini, job yang selesai dihapus setelah satu hari (atau melebihi 10.000 job terbaru), dan job yang gagal setelah satu minggu, cukup lama untuk Anda periksa. Satuan waktu adalah detik.
- **`jobId`.** Setiap email memiliki key, seperti `welcome-<user id>`. Jika digunakan sebagai id job, penambahan email yang sama dua kali menjadi no-op selama job pertama masih ada di Redis. Begitu `removeOnComplete` menghapusnya, id yang sama dapat ditambahkan kembali, sehingga id job saja tidak membuat email menjadi unik: tabel `sent_emails` yang melakukannya, di [Kirim setiap email sekali](/tutorials/background-jobs#kirim-setiap-email-sekali). BullMQ menolak id berupa bilangan bulat, serta sebagian besar id yang mengandung `:`, oleh karena itu digunakan tanda hubung.

Opsi tersebut diteruskan pada setiap `add()`, bukan sebagai default queue, sehingga posisinya berdampingan dengan job yang dikenainya. [Opsi job](/application/queues#opsi-job) mencantumkan opsi lainnya, seperti `delay` dan `priority`.

Module fitur mendaftarkan queue tersebut, beserta para provider pada bagian-bagian berikutnya:

```typescript
@@filename(src/emails/emails.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { UsersModule } from '../users/users.module.js';
import { DigestMail } from './digest.mail.js';
import { DigestRepository } from './digest.repository.js';
import { DigestScheduler } from './digest.scheduler.js';
import { EMAILS_QUEUE, EmailJobs } from './email.jobs.js';
import { EmailProcessor } from './email.processor.js';
import { SentEmailsRepository } from './sent-emails.repository.js';
import { WelcomeMail } from './welcome.mail.js';
import { WelcomeMailHandler } from './welcome-mail.handler.js';

@Module({
  imports: [BullModule.registerQueue({ name: EMAILS_QUEUE }), UsersModule],
  providers: [
    EmailJobs,
    // With MAIL_WORKER=off, this process adds jobs and leaves running them to others.
    ...(process.env.MAIL_WORKER === 'off' ? [] : [EmailProcessor]),
    WelcomeMail,
    DigestMail,
    DigestRepository,
    SentEmailsRepository,
    DigestScheduler,
    WelcomeMailHandler,
  ],
  exports: [EmailJobs],
})
export class EmailsModule {}
```

#### Menyerahkan email selamat datang ke queue

Pendaftaran (sign-up) menyisipkan data pengguna. Di mana ia seharusnya menambahkan job selamat datang?

- **Di dalam transaksi basis data, sebelum di-commit:** Redis bukan bagian dari transaksi. Worker dapat mengambil job sebelum commit terjadi, dan tidak menemukan pengguna. Atau transaksi melakukan rollback setelah job ditambahkan, sehingga seseorang menerima email selamat datang untuk akun yang tidak ada.
- **Setelah commit:** job selalu menemukan pengguna. Namun, kedua penulisan tersebut tetap menuju dua sistem yang tidak saling terikat. Crash atau deploy di antara commit dan `queue.add()` akan menghilangkan email tersebut, dan saat Redis sedang tidak aktif, pendaftaran gagal dengan 500 untuk akun yang sebenarnya sudah dibuat, sehingga pengguna mungkin mencoba lagi.

Untuk email selamat datang, opsi kedua dengan error yang ditangkap dan dicatat (logged) mungkin sudah cukup. Jika job tidak boleh hilang, gunakan [transactional outbox](/reliability/outbox). `outbox.add()` menulis pesan ke sebuah tabel pada basis data yang sama, **di dalam transaksi yang sama** dengan pengguna, sehingga keduanya di-commit atau tidak sama sekali. Sebuah relay kemudian menyerahkan pesan yang telah di-commit ke handler, dan mencobanya ulang dengan backoff hingga berhasil:

```typescript
@@filename(src/auth/credentials.service)
import { ConflictException, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Outbox } from '@nestjs/outbox';
import type { NodePgDatabase, NodePgTransaction } from 'drizzle-orm/node-postgres';
import type { UserSignedUp } from '../emails/welcome-mail.handler.js';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly outbox: Outbox<NodePgTransaction<{}>>,
  ) {}

  async register(email: string, password: string): Promise<User> {
    const passwordHash = await this.passwordHasher.hash(password);
    const user = await this.db.transaction(async (tx) => {
      const user = await this.usersRepository.create(email, passwordHash, tx);
      if (!user) {
        throw new ConflictException('Email already registered');
      }
      // Same transaction: the message commits with the user, or neither does.
      await this.outbox.add<UserSignedUp>(tx, { topic: 'user.signed-up', payload: { userId: user.id } });
      return user;
    });
    this.outbox.notify(); // hand it to the queue now, not at the next poll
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

`UsersRepository.create()` menerima transaksi tersebut, sehingga operasi insert berjalan di dalamnya:

```typescript
@@filename(src/users/users.repository)
// ...
  /** The new user, or `null` when the email is taken. Pass a transaction as `db` to insert in it. */
  async create(email: string, passwordHash: string, db: Pick<NodePgDatabase, 'insert'> = this.db): Promise<User | null> {
    // One statement: two sign-ups with the same email can't both succeed.
    const [user] = await db
      .insert(users)
      .values({ email: normalize(email), passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning(columns);
    return user ?? null;
  }
```

Handler berjalan setelah commit, lalu menambahkan job:

```typescript
@@filename(src/emails/welcome-mail.handler)
import { Injectable } from '@nestjs/common';
import { OnOutboxMessage } from '@nestjs/outbox';
import { EmailJobs } from './email.jobs.js';

export interface UserSignedUp {
  userId: string;
}

@Injectable()
export class WelcomeMailHandler {
  constructor(private readonly emailJobs: EmailJobs) {}

  // Runs once the sign-up committed. If Redis is down, the outbox retries with backoff.
  @OnOutboxMessage('user.signed-up', { consumer: 'welcome-mail' })
  async queueWelcome({ userId }: UserSignedUp) {
    await this.emailJobs.welcome(userId);
  }
}
```

- **Tidak ada yang perlu dibuat.** `PostgresOutboxStore`, yang didaftarkan di root module, menyimpan pesannya di schema tersendiri, `nest_outbox`, yang dibuat dan dimigrasi saat startup di luar produksi. Di produksi, terapkan migrasinya sebagai langkah rilis dengan `npx @nestjs/outbox migrate`, berdampingan dengan `npx drizzle-kit migrate` (lihat [Simpan pesan di basis data Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda)).
- **Teruskan transaksinya, jangan basis datanya.** `outbox.add()` menolak basis data itu sendiri, karena penulisannya akan di-commit secara terpisah.
- **`notify()`** membangunkan relay tepat setelah commit. Tanpa ini, pesan baru keluar pada poll berikutnya, satu detik kemudian.
- **Redis tidak aktif adalah penundaan, bukan error.** Selama `queue.add()` gagal atau menggantung, relay menghitung setiap percobaan sebagai gagal dan mencobanya ulang dengan backoff, secara bawaan 20 kali selama 30 hingga 60 menit. Pendaftaran sudah mengembalikan 201. Pesan yang tidak pernah berhasil akan berpindah ke dead letter milik outbox (lihat [Percobaan ulang dan dead-letter queue](/reliability/outbox#percobaan-ulang-dan-dead-letter-queue)).
- **Dua kali tidak berbahaya.** Relay mengirimkan setidaknya sekali (at least once), dan inbox milik handler (`consumer`) melewati sebagian besar pengulangan. Pengulangan yang lolos akan menambahkan job yang id-nya sudah ada, dan BullMQ mengabaikannya.

#### Kirim setiap email sekali

Sebuah job dapat berjalan lebih dari sekali. BullMQ mencoba ulang job yang gagal, bahkan ketika emailnya sudah terkirim sebelum kegagalan terjadi, dan menjalankan ulang job ketika worker-nya berhenti memperbarui lock setelah crash atau terhentinya event-loop dalam waktu lama. Producer juga dapat menambahkan email yang sama dua kali: outbox mengirimkan setidaknya sekali, dan digest dapat diantrekan kembali setelah job-nya dihapus. Semua itu tidak boleh sampai ke pengguna sebagai email kedua.

Tabel `sent_emails` mencatat setiap email berdasarkan key-nya. Sebelum worker mengirim, ia **mengklaim** email tersebut dengan satu pernyataan kondisional, lalu mencatatnya sebagai terkirim begitu server email menerimanya:

```typescript
@@filename(src/emails/sent-emails.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sentEmails } from '../database/schema.js';

export class EmailInProgressError extends Error {}

@Injectable()
export class SentEmailsRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /**
   * Runs `send` unless the email with this key was sent already. Of two workers that run the
   * same email at once, one sends it; the other throws EmailInProgressError, and its retry
   * finds it sent.
   */
  async sendOnce(key: string, userId: string, send: () => Promise<unknown>): Promise<'sent' | 'already sent'> {
    if (!(await this.claim(key, userId))) {
      const [row] = await this.db.select({ sentAt: sentEmails.sentAt }).from(sentEmails).where(eq(sentEmails.key, key));
      if (row?.sentAt) {
        return 'already sent';
      }
      throw new EmailInProgressError(`Email ${key} is being sent by another worker`);
    }
    try {
      await send();
    } catch (error) {
      // Give the claim back, so the job's retry can take it again.
      await this.db.delete(sentEmails).where(and(eq(sentEmails.key, key), isNull(sentEmails.sentAt)));
      throw error;
    }
    await this.db.update(sentEmails).set({ sentAt: sql`now()` }).where(eq(sentEmails.key, key));
    return 'sent';
  }

  /** One statement: inserts the claim, or takes over one that a crashed worker left behind. */
  private async claim(key: string, userId: string): Promise<boolean> {
    const claimed = await this.db
      .insert(sentEmails)
      .values({ key, userId })
      .onConflictDoUpdate({
        target: sentEmails.key,
        set: { claimedAt: sql`now()` },
        setWhere: sql`${sentEmails.sentAt} is null and ${sentEmails.claimedAt} < now() - interval '5 minutes'`,
      })
      .returning({ key: sentEmails.key });
    return claimed.length === 1;
  }
}
```

- **Klaim berupa satu pernyataan.** `INSERT ... ON CONFLICT DO UPDATE ... WHERE` menyisipkan baris, atau mengambil alih klaim yang tidak diselesaikan siapa pun dalam 5 menit. Dari dua worker yang berebut email yang sama, PostgreSQL membiarkan salah satunya menyisipkan baris; pernyataan yang lain menunggu insert tersebut di-commit, lalu tidak mengubah apa pun. Menggunakan `SELECT` untuk memeriksa baris yang diikuti `INSERT` akan membiarkan keduanya lolos: pengujian di akhir tutorial ini menunjukkannya.
- **Yang kalah tidak mengirim.** Jika email sudah ditandai terkirim, job-nya selesai sebagai `already sent`. Jika masih dalam proses pengiriman, job melempar error, dan percobaan ulang BullMQ beberapa detik kemudian akan menemukannya sudah terkirim.
- **Pengiriman yang gagal mengembalikan klaim.** Percobaan job berikutnya mengklaimnya kembali. Tanpa itu, server email yang menolak percobaan pertama akan meninggalkan klaim yang memblokir setiap percobaan ulang selama 5 menit.
- **Tidak ada transaksi yang ditahan tetap terbuka selama pengiriman.** Klaim di-commit sendiri, sehingga pengiriman tidak menahan koneksi basis data maupun lock baris selama server email memprosesnya.
- **Celah kecil tetap ada.** Worker yang crash setelah server email menerima email, sebelum `UPDATE`, meninggalkan klaim tanpa `sent_at`. Lima menit kemudian percobaan ulang mengirimnya kembali, dengan `idempotencyKey` yang sama (di bawah), sehingga duplikatnya membawa `Message-ID` yang sama, yang digunakan Gmail dan penerima lain untuk membuangnya. Melalui Resend, key tersebut adalah idempotency key yang ditegakkan oleh penyedia. Itulah yang paling mendekati tepat sekali (exactly once) untuk email.

Worker-nya adalah sebuah **processor**: provider yang meng-extend `WorkerHost`, yang `process()`-nya dipanggil BullMQ untuk setiap job (lihat [Consumers](/application/queues#consumer)):

```typescript
@@filename(src/emails/email.processor)
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { MailError, Mailer } from '@nestjs/mail';
import { UnrecoverableError, type Job } from 'bullmq';
import { UsersRepository } from '../users/users.repository.js';
import { DigestMail } from './digest.mail.js';
import { DigestRepository } from './digest.repository.js';
import { digestKey, EMAILS_QUEUE, welcomeKey, type DigestJob, type WelcomeJob } from './email.jobs.js';
import { SentEmailsRepository } from './sent-emails.repository.js';
import { WelcomeMail } from './welcome.mail.js';

const sendOptions = (key: string) => ({
  // BullMQ retries the job: one attempt per run.
  retry: false as const,
  // A resend of the same email keeps its Message-ID.
  idempotencyKey: key,
  // Well under the 5-minute claim, so no send outlives it.
  signal: AbortSignal.timeout(60_000),
});

// Up to 5 jobs at once, in each process that runs the worker.
@Processor(EMAILS_QUEUE, { concurrency: 5 })
export class EmailProcessor extends WorkerHost {
  constructor(
    private readonly mailer: Mailer,
    private readonly usersRepository: UsersRepository,
    private readonly digestRepository: DigestRepository,
    private readonly sentEmails: SentEmailsRepository,
  ) {
    super();
  }

  async process(job: Job): Promise<string> {
    try {
      switch (job.name) {
        case 'welcome':
          return await this.welcome(job.data);
        case 'digest':
          return await this.digest(job.data);
        default:
          throw new UnrecoverableError(`Unknown job ${job.name}`);
      }
    } catch (error) {
      // A refused address won't be accepted on the next attempt: fail the job now.
      if (error instanceof MailError && error.permanent) {
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  }

  private async welcome({ userId }: WelcomeJob) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      return 'user deleted';
    }
    const key = welcomeKey(userId);
    return this.sentEmails.sendOnce(key, userId, () =>
      this.mailer.send(WelcomeMail, { to: user.email, data: user, ...sendOptions(key) }),
    );
  }

  private async digest({ userId, day }: DigestJob) {
    const user = await this.usersRepository.findById(userId);
    const titles = await this.digestRepository.titlesOn(userId, day);
    if (!user || titles.length === 0) {
      return 'nothing to send';
    }
    const key = digestKey(userId, day);
    return this.sentEmails.sendOnce(key, userId, () =>
      this.mailer.send(DigestMail, { to: user.email, data: { day, titles }, ...sendOptions(key) }),
    );
  }
}
```

- **`retry: false`.** Mailer mencoba ulang kegagalan sementara sebanyak tiga kali secara bawaan. BullMQ sudah mencoba ulang job tersebut, dalam hitungan menit bukan detik; percobaan ulang di kedua lapisan akan melipatgandakan jumlahnya.
- **`idempotencyKey`** adalah key milik email tersebut. Mailer menurunkan header `Message-ID` darinya, sehingga pengiriman ulang email yang sama membawa header yang sama.
- **`signal`** membatalkan pengiriman setelah satu menit, dan percobaan ulang job akan mencoba lagi. Klaim bertahan selama 5 menit, sehingga harus lebih lama dari pengiriman terlama: pertukaran SMTP dapat memakan waktu hingga 5 menit hanya untuk data pesan saja, dan worker kedua akan mengambil alih klaim sementara yang pertama masih mengirim.
- **`UnrecoverableError`** berasal dari BullMQ: job yang melemparnya langsung gagal, tanpa sisa percobaannya. Error email yang flag `permanent`-nya disetel, seperti balasan SMTP 5xx (`550 User unknown`), tidak akan berhasil pada percobaan berikutnya juga. Setiap error lainnya—balasan 4xx, timeout, atau koneksi terputus—akan dicoba ulang dengan backoff.
- **`concurrency: 5`** memungkinkan satu proses mengirim lima email sekaligus. Setiap proses yang menjalankan worker menambahkan lima lagi.
- **Pengguna dibaca saat job dijalankan.** Pengguna yang dihapus sementara itu tidak menerima apa pun, dan pengguna yang mengubah alamatnya akan menerima email di alamat yang baru.

#### Mengirim digest dari satu instance

Setiap sore pukul 18:00 UTC, setiap pengguna yang mengubah catatan hari itu menerima ringkasannya. Dua query: satu untuk siapa yang menerima digest dan satu untuk isinya:

```typescript
@@filename(src/emails/digest.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gte, lt } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { notes } from '../database/schema.js';

/** The UTC day of `date`, as YYYY-MM-DD. */
export const utcDay = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class DigestRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** The users who changed a note on `day`. */
  async authorsOn(day: string): Promise<string[]> {
    const rows = await this.db.selectDistinct({ ownerId: notes.ownerId }).from(notes).where(changedOn(day));
    return rows.map((row) => row.ownerId);
  }

  /** The titles of the notes a user changed on `day`, oldest first. */
  async titlesOn(userId: string, day: string): Promise<string[]> {
    const rows = await this.db
      .select({ title: notes.title })
      .from(notes)
      .where(and(eq(notes.ownerId, userId), changedOn(day)))
      .orderBy(asc(notes.updatedAt))
      .limit(50);
    return rows.map((row) => row.title);
  }
}

function changedOn(day: string) {
  const start = new Date(`${day}T00:00:00Z`);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  return and(gte(notes.updatedAt, start), lt(notes.updatedAt, end));
}
```

Sebuah scheduled job mengantrekan satu job email per pengguna. Mengantrekan itu cepat, dan setiap digest kemudian memiliki percobaan ulangnya sendiri: server email yang menolak satu alamat tidak menunda digest siapa pun lainnya:

```typescript
@@filename(src/emails/digest.scheduler)
import { Injectable, Logger } from '@nestjs/common';
import { OnOneInstance } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
import { DigestRepository, utcDay } from './digest.repository.js';
import { EmailJobs } from './email.jobs.js';

@Injectable()
export class DigestScheduler {
  private readonly logger = new Logger(DigestScheduler.name);

  constructor(
    private readonly digestRepository: DigestRepository,
    private readonly emailJobs: EmailJobs,
  ) {}

  // Every evening at 18:00 UTC, on one instance of the application.
  @Cron(process.env.DIGEST_CRON ?? '0 18 * * *', { name: 'daily-digest', timeZone: 'UTC' })
  @OnOneInstance({ key: 'mail:daily-digest' })
  async enqueueDigests(): Promise<number> {
    const day = utcDay(new Date());
    const userIds = await this.digestRepository.authorsOn(day);
    // One job per user: a slow or failing send delays nobody else's digest.
    await this.emailJobs.digests(day, userIds);
    this.logger.log(`Digests of ${day}: ${userIds.length} queued`);
    return userIds.length;
  }
}
```

`@nestjs/schedule` menjalankan method tersebut pada setiap instance aplikasi. Dengan tiga instance, ketiganya akan menjalankan query catatan dan mengantrekan job yang sama. Id job memang membuat job ekstra menjadi no-op, tetapi pekerjaannya tetap berjalan tiga kali, dan job yang melakukan sesuatu tanpa natural key, seperti memanggil layanan lain, akan melakukannya tiga kali. `@OnOneInstance()` menjalankan method pada satu instance saja: instance pertama yang scheduler-nya aktif akan mengambil lease atas job tersebut, memperbaruinya selama aktif, dan menjalankan setiap tick, sementara yang lain melewatinya. Jika pemiliknya mati, instance lain mengambil alih pada tick pertamanya setelah lease kedaluwarsa, 30 detik kemudian. [Jalankan setiap job di satu instance](/reliability/locks#jalankan-setiap-job-pada-satu-instance) menjelaskan lease tersebut, dan mengapa tick tidak dikejar kembali.

Ekspresi cron berasal dari `process.env.DIGEST_CRON`, dibaca saat file dimuat, yaitu sebelum `ConfigModule` membaca `.env`. Setel di environment proses, seperti yang dilakukan bagian [Cobalah](/tutorials/background-jobs#coba-sekarang), untuk melihat digest tanpa menunggu sore hari.

Para instance menyepakati siapa yang memegang lease melalui sebuah **lock store** yang mereka gunakan bersama. `@nestjs/locks` mendefinisikan kontraknya, `LockStore`, dan menyimpan lock di memori hingga Anda mendaftarkannya, yang hanya mengecualikan pemanggil dalam proses yang sama: dengan `NODE_ENV` disetel ke `production`, ia menolak untuk berjalan dengan cara itu. API sudah memiliki Redis, sehingga store-nya adalah yang berasal dari [Store di Redis](/reliability/locks#store-di-redis), pada client ioredis tersendiri:

```typescript
@@filename(src/redis/redis.module)
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config.js';

export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new Redis(config.get('REDIS_URL', { infer: true })),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  // After onModuleDestroy(), where running jobs finish and hand their locks back.
  async onApplicationShutdown() {
    await this.redis.quit();
  }
}
```

Lock store tersebut mengimplementasikan `LockStore` pada client itu:

```typescript
@@filename(src/redis/redis-lock.store)
import { Inject, Injectable } from '@nestjs/common';
import { LocksStorage, type LockAcquireResult, type LockStore } from '@nestjs/locks';
import type { Redis } from 'ioredis';
import { REDIS } from './redis.module.js';

// Takes the lock if nobody holds it, expiring on Redis's clock, and draws a fencing token
// from a counter that never goes back. Returns the token, or 0.
const ACQUIRE = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return 0
`;

// Renews the lock, if it is still ours.
const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

// Deletes the lock, if it is still ours.
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** Where the fencing counter lives; no lock key can be named like it. */
const FENCING_COUNTER = 'locks:fencing-token';

@Injectable()
export class RedisLockStore implements LockStore {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    const token = Number(await this.redis.eval(ACQUIRE, 2, this.key(key), FENCING_COUNTER, owner, ttl));
    return token > 0 ? { acquired: true, fencingToken: token } : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    return (await this.redis.eval(RENEW, 1, this.key(key), owner, ttl)) === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    return (await this.redis.eval(RELEASE, 1, this.key(key), owner)) === 1;
  }

  private key(key: string) {
    return `locks:key:${key}`;
  }
}
```

Setiap method berupa satu skrip Lua, yang dijalankan Redis secara atomik: dari berapa pun jumlah instance yang mencoba memperoleh lease pada saat bersamaan, hanya satu yang mendapatkannya. Berikan persistensi dan `maxmemory-policy noeviction` pada Redis tersebut: lock yang ter-evict adalah lock yang hilang, dan fencing counter tidak boleh pernah mundur. `RedisLockStore` didaftarkan di root module, berdampingan dengan store milik outbox.

#### Shutdown tanpa kehilangan email

Sebuah deploy menghentikan setiap instance lama dengan `SIGTERM`. `main.ts` sudah memanggil `app.enableShutdownHooks()`, dari tutorial JWT, dan setiap bagian dari tutorial ini menggunakan hook yang diaktifkannya:

1. Pada fase pertama, worker BullMQ ditutup: mereka tidak menerima job baru, dan menunggu job yang sedang dijalankan selesai. Lease digest dikembalikan, sehingga tick berikutnya dari instance lain mengambilnya tanpa menunggu 30 detik, dan outbox relay menyelesaikan apa yang sedang dipublikasikan.
2. Pada fase terakhir, queue menutup koneksi Redis mereka, client lock store keluar, dan database pool diakhiri. Tidak ada yang dibutuhkan oleh job yang sedang selesai ditutup sebelum job tersebut selesai.

Platform menunggu hal tersebut, tetapi tidak selamanya: Kubernetes secara default mengirim `SIGKILL` 30 detik setelah `SIGTERM` (`terminationGracePeriodSeconds`). Pastikan durasinya lebih lama dari job terlama Anda. Proses yang dihentikan paksa di tengah job tidak kehilangan apa pun: BullMQ menyadari bahwa lock job tersebut kedaluwarsa, dan menjalankannya kembali di worker lain (lihat [stalled jobs](https://docs.bullmq.io/guide/workers/stalled-jobs) di dokumentasi BullMQ), tempat `sent_emails` menangani email yang mungkin sudah terkirim.

##### Jalankan worker di prosesnya sendiri

Sejauh ini semuanya berjalan dalam satu proses: API, worker, relay, dan scheduler. Itu adalah awal yang baik. Begitu pengiriman email bersaing dengan request untuk CPU, atau Anda ingin menskalakan keduanya secara terpisah, jalankan worker di prosesnya sendiri. Application context menjalankan module yang sama tanpa server HTTP:

```typescript
@@filename(src/worker)
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

// The same application without the HTTP server: it runs the email jobs, the outbox relay and the digest.
const app = await NestFactory.createApplicationContext(AppModule, { instrument: ObserveInstrument });
app.enableShutdownHooks();
```

Tambahkan script untuk itu ke `package.json`:

```json
"start:worker": "node dist/worker"
```

Kemudian jalankan instance API dengan `MAIL_WORKER=off`, yang mengecualikan `EmailProcessor` dari `EmailsModule` (nilai ini dibaca saat berkas module dimuat, seperti `DIGEST_CRON`, jadi atur di environment), dan worker dengan `npm run start:worker`. Instance API menambahkan job, dan proses worker mengirimkannya. Outbox relay dan digest scheduler dapat berjalan di salah satu jenis proses: relay berbagi pekerjaannya melalui lease di PostgreSQL, dan digest berjalan pada satu instance di mana pun ia berada.

#### Coba sekarang

Build aplikasi dan jalankan, dengan digest setiap sepuluh detik alih-alih setiap malam (ekspresi enam field dimulai dengan detik):

```bash
$ npm run build
$ DIGEST_CRON='*/10 * * * * *' npm run start:prod
```

Saat startup, outbox dan lock mencatat store mereka, dan pada start pertama store outbox membuat schema-nya:

```bash
LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
LOG [LocksModule] LocksStorage: RedisLockStore
LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
```

Daftar. Response kembali sebelum email apa pun dikirim (token dipersingkat):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
```

Sesaat kemudian worker mengirim email sambutan, yang ditulis oleh log transport ke konsol:

```bash
LOG [LogMailTransport] "Welcome to Notes" to ada@example.com
DEBUG [LogMailTransport] Hi ada@example.com,

your account is ready. On the days you change notes, we'll send you a digest of them in the evening.
```

Tambahkan dua catatan, salah satunya dengan markup di judulnya:

```bash
$ TOKEN=eyJhbGciOiJIUzI1NiIs...
$ curl localhost:3000/notes -H "Authorization: Bearer $TOKEN" --json '{"title":"Plan the trip"}'
$ curl localhost:3000/notes -H "Authorization: Bearer $TOKEN" --json '{"title":"Fix the <script> tag"}'
```

Pada tick berikutnya, instance mengambil lease digest dan memasukkan digest Ada ke queue. Bagian teks menampilkan judul seperti yang ditulis Ada; di bagian HTML, judul tersebut di-escape:

```bash
LOG [Locks] DigestScheduler.enqueueDigests runs on this instance (lease "mail:daily-digest:owner", fencing token 1)
LOG [DigestScheduler] Digests of 2026-11-19: 1 queued
LOG [LogMailTransport] "Your notes on 2026-11-19" to ada@example.com
DEBUG [LogMailTransport] You changed 2 notes today:

- Plan the trip
- Fix the <script> tag
```

Jalankan instance kedua dari terminal lain. Tick-nya dilewati, karena instance pertama memegang lease:

```bash
$ PORT=3001 DIGEST_CRON='*/10 * * * * *' npm run start:prod
DEBUG [Locks] Skipped DigestScheduler.enqueueDigests: it runs on another instance
DEBUG [Locks] Skipped DigestScheduler.enqueueDigests: it runs on another instance
```

Instance pertama terus memasukkan digest Ada ke queue setiap sepuluh detik, dan tidak ada digest kedua yang dikirim: id job masih berada di Redis, sehingga BullMQ tidak menambahkannya lagi, dan job tersebut berjalan sekali. Setiap email dikirim sekali:

```bash
$ docker exec notes-db psql -U postgres -d notes -c "SELECT key, sent_at FROM sent_emails"
                          key                           |            sent_at
--------------------------------------------------------+-------------------------------
 welcome-43a07bfa-3964-429c-b940-1d592c4d0f6a           | 2026-11-19 22:15:13.292295+00
 digest-43a07bfa-3964-429c-b940-1d592c4d0f6a-2026-11-19 | 2026-11-19 22:15:20.026325+00
```

Terakhir, hentikan Redis dan daftar lagi. Pendaftaran tetap berhasil, secepat sebelumnya:

```bash
$ docker stop notes-redis
$ curl -s -o /dev/null -w '%{http_code} in %{time_total}s\n' localhost:3000/auth/sign-up --json '{"email":"grace@example.com","password":"correct horse battery"}'
201 in 0.434314s
```

Outbox tidak dapat menyerahkan pesan ke queue, dan mencoba lagi. Tick digest juga gagal, karena lock store tidak merespons, dan dilewati; ioredis juga mencatat koneksi yang ditolak. Jalankan Redis kembali, dan email sambutan terkirim:

```bash
WARN [OutboxRelay] Retrying user.signed-up 01a1f5e1-0d77-7110-8846-f7efc7ed9ad8 in 772ms (attempt 1 of 20 failed): OutboxPublishTimeoutError: Publish did not settle within 10000ms
ERROR [Scheduler] Error: DigestScheduler.enqueueDigests did not run: the lock store failed (RedisLockStore.acquire() for the lock "mail:daily-digest:owner" did not answer within 10000ms (storeTimeout))
$ docker start notes-redis
LOG [LogMailTransport] "Welcome to Notes" to grace@example.com
```

#### Mengujinya

Pengujian menjalankan aplikasi sebenarnya terhadap server PostgreSQL sebenarnya, melalui sebuah pool, tempat dua eksekusi job yang sama benar-benar saling berlomba (race), dan Redis sebenarnya, tempat BullMQ menjalankan job. Hanya pengiriman yang diganti: `InMemoryMailTransport` dari `@nestjs/mail` menyimpan setiap email yang diterimanya, dengan helper untuk menemukannya, dan `failNext()` membuat pengiriman berikutnya gagal (lihat [Pengujian](/application/mail#pengujian)). Subclass kecil juga dapat menahan pengiriman berikutnya tetap terbuka, seperti yang dilakukan server email yang lambat.

Konfigurasi Vitest mengarahkan aplikasi ke database Redis milik pengujian sendiri, dan memindahkan jadwal digest ke tanggal yang tidak pernah tiba selama pengujian berjalan, karena pengujian memanggilnya sendiri:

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
      // A Redis database of the tests' own: they empty it.
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
      // February 29th, 3 AM: the tests run the digest themselves.
      DIGEST_CRON: '0 3 29 2 *',
    },
  },
});
```

Pengujian memeriksa email sambutan, job yang berjalan tiga kali sekaligus, percobaan ulang dan penolakan, digest pada dua instance, dan shutdown:

```typescript
@@filename(test/emails.e2e-spec)
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getQueueToken } from '@nestjs/bullmq';
import { getDrizzleToken } from '@nestjs/drizzle';
import { InMemoryMailTransport, MailSmtpError, MailTransport, type MailMessage } from '@nestjs/mail';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { sentEmails, users } from '../src/database/schema.js';
import { DigestMail } from '../src/emails/digest.mail.js';
import { DigestScheduler } from '../src/emails/digest.scheduler.js';
import { EMAILS_QUEUE, EmailJobs, welcomeKey } from '../src/emails/email.jobs.js';
import { WelcomeMail } from '../src/emails/welcome.mail.js';

/** Keeps the mails, and can hold the next send open, as a slow mail server would. */
class Mailbox extends InMemoryMailTransport {
  private gate?: { started: () => void; released: Promise<void> };

  holdNext() {
    let started!: () => void;
    let release!: () => void;
    const sending = new Promise<void>((resolve) => (started = resolve));
    this.gate = { started, released: new Promise((resolve) => (release = resolve)) };
    return { sending, release };
  }

  override async send(message: MailMessage) {
    const gate = this.gate;
    this.gate = undefined;
    gate?.started();
    await gate?.released;
    return super.send(message);
  }
}

// A real PostgreSQL with a pool, so two runs of one job really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Emails (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  const mailbox = new Mailbox();
  let app: NestNodeApplication;
  let queue: Queue;

  /** An instance of the application, on a pool of its own. Several share the queue and the locks. */
  async function start() {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(drizzle({ client: new Pool({ connectionString: url }) }))
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .compile();
    const instance = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await instance.init();
    return instance;
  }

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, refresh_tokens CASCADE`);
    await db.execute(sql`DROP SCHEMA IF EXISTS nest_outbox CASCADE`); // the store creates it again
    // Jobs and locks left over from an earlier run would be processed at startup.
    const redis = new Redis(process.env.REDIS_URL!);
    await redis.flushdb();
    await redis.quit();
    app = await start();
    queue = app.get<Queue>(getQueueToken(EMAILS_QUEUE));
  });

  afterAll(() => db.$client.end());
  beforeEach(() => mailbox.clear());

  let clients = 0;

  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      remoteAddress: `10.0.0.${++clients}`, // sign-up is rate-limited per IP address
    });
    expect(res.statusCode).toBe(201);
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  /** A user inserted directly, so no welcome job is queued for them. */
  async function createUser(email: string) {
    const [user] = await db.insert(users).values({ email, passwordHash: 'unused' }).returning();
    return user.id;
  }

  /** Waits for a job to finish, and returns it. */
  function finished(id: string) {
    return vi.waitUntil(
      async () => {
        const job = await queue.getJob(id);
        return job?.finishedOn ? job : undefined;
      },
      { timeout: 10_000 },
    );
  }

  it('sends a welcome email after sign-up, outside the request', async () => {
    await signUp('ada@example.com');

    const mail = await vi.waitUntil(() => mailbox.find({ to: 'ada@example.com', mail: WelcomeMail }));
    expect(mail.subject).toBe('Welcome to Notes');
  });

  it('sends one email, however many times its job runs at once', async () => {
    const userId = await createUser('bob@example.com');
    const { sending, release } = mailbox.holdNext(); // the first send takes a moment
    const options = { attempts: 3, backoff: { type: 'fixed', delay: 500 } };

    // Three copies of the job: a redelivery, or a job added again after the first was removed.
    const jobs = await Promise.all([1, 2, 3].map(() => queue.add('welcome', { userId }, options)));
    await sending;
    await sleep(200); // the other two copies run meanwhile
    release();
    const results = await Promise.all(jobs.map((job) => finished(job.id!)));

    expect(results.map((job) => job.returnvalue).sort()).toEqual(['already sent', 'already sent', 'sent']);
    expect(results.map((job) => job.attemptsMade).sort()).toEqual([1, 2, 2]); // the copies waited for the first
    expect(mailbox.filter({ to: 'bob@example.com' })).toHaveLength(1);
  });

  it('retries a send that failed', async () => {
    mailbox.failNext(new MailSmtpError('DATA', { code: 451, text: 'Try again later' }));
    const userId = await createUser('carol@example.com');

    await app.get(EmailJobs).welcome(userId);
    const job = await finished(welcomeKey(userId));

    expect(job.attemptsMade).toBe(2); // the second attempt, 2 seconds later, sent it
    mailbox.assertSent({ to: 'carol@example.com', mail: WelcomeMail });
  });

  it('fails a send that the mail server refuses, without retrying', async () => {
    mailbox.failNext(new MailSmtpError('RCPT TO', { code: 550, text: 'User unknown' }));
    const userId = await createUser('nobody@example.com');

    await app.get(EmailJobs).welcome(userId);
    const job = await finished(welcomeKey(userId));

    expect(await job.getState()).toBe('failed');
    expect(job.attemptsMade).toBe(1);
    const claims = await db.select().from(sentEmails).where(eq(sentEmails.userId, userId));
    expect(claims).toEqual([]); // released: sending it again later is possible
  });

  it('queues the digests on one instance, and escapes what users wrote', async () => {
    const dave = await signUp('dave@example.com');
    await app.inject({ method: 'POST', url: '/notes', headers: dave, payload: { title: 'Fix <script> tag' } });
    const other = await start();

    // Both instances' schedulers fire at the same moment.
    const runs = await Promise.all([app, other].map((instance) => instance.get(DigestScheduler).enqueueDigests()));
    await other.close();

    expect(runs.filter((run) => run !== undefined)).toEqual([1]); // the other instance skipped it
    const mail = await vi.waitUntil(() => mailbox.find({ to: 'dave@example.com', mail: DigestMail }));
    expect(mail.html).toContain('<li>Fix &lt;script&gt; tag</li>');
  });

  it('finishes the email in flight before it shuts down', async () => {
    const { sending, release } = mailbox.holdNext();
    const userId = await createUser('erin@example.com');
    await app.get(EmailJobs).welcome(userId);
    await sending;

    let closed = false;
    const closing = app.close().then(() => (closed = true));
    await sleep(500);
    expect(closed).toBe(false); // waiting for the worker's job
    release();
    await closing;

    mailbox.assertSent({ to: 'erin@example.com' });
    const [claim] = await db.select().from(sentEmails).where(eq(sentEmails.userId, userId));
    expect(claim.sentAt).not.toBeNull();
  });
});
```

- **Salinan job saling berlomba.** Pengiriman salinan pertama ditahan tetap terbuka, sehingga dua salinan lainnya berjalan saat sedang dikirim: keduanya menemukan klaim tersebut, gagal pada percobaan pertama, dan percobaan ulangnya mendapati email sudah terkirim. `attemptsMade` menunjukkan perlombaan tersebut terjadi.
- **Pengujian percobaan ulang menggunakan opsi job milik aplikasi sendiri.** Balasan 451 bersifat sementara, sehingga job berjalan kembali setelah backoff 2 detik, dan percobaan kedua mengirim email.
- **Dua instance, satu eksekusi digest.** Scheduler kedua instance terpicu sekaligus, dan hanya satu panggilan yang berjalan; yang lainnya selesai tanpa berjalan.
- **Shutdown menunggu job yang sedang berjalan**, dan baris email ditandai terkirim sebelum `close()` selesai.

Buat database pengujian, dan jalankan pengujian dengan nomor database Redis miliknya sendiri, karena pengujian akan mengosongkannya. Kedua berkas pengujian menggunakan database yang sama, sehingga dijalankan satu per satu:

```bash
$ docker exec notes-db psql -U postgres -c "CREATE DATABASE notes_test"
$ TEST_DATABASE_URL=postgres://postgres:notes@localhost:5432/notes_test TEST_REDIS_URL=redis://localhost:6379/1 npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  11 passed (11)
```

Ganti klaim di `sendOnce()` dengan `SELECT` untuk baris tersebut dan `INSERT` setelah pengiriman, maka pengujian "sends one email, however many times its job runs at once" akan gagal: dua dari tiga salinan mengirim email.

#### Daftar periksa produksi

Semua yang ada di [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Khusus untuk email dan job:

- **Kirim melalui transport sungguhan.** Atur `MAIL_TRANSPORT=smtp` dan `SMTP_URL`, atau ganti dengan transport milik provider HTTP. Dengan `NODE_ENV=production`, mail module memperingatkan saat startup bahwa `LogMailTransport` tidak mengirimkan email. Konfigurasikan SPF, DKIM, dan DMARC untuk domain pengirim; [daftar periksa bab mail](/application/mail#daftar-periksa-produksi) membahas sisanya.
- **Berikan Redis persistensi dan `maxmemory-policy noeviction`.** Job queue dan lock tersimpan di sana. Job yang terhapus (evicted) adalah email yang tidak pernah terkirim, dan lock yang terhapus memungkinkan instance kedua menjalankan digest.
- **Terapkan migrasi outbox saat deploy**, dengan `npx @nestjs/outbox migrate`, di samping `npx drizzle-kit migrate`. Dengan `NODE_ENV=production`, store tidak melakukan migrasi saat startup, dan menolak untuk berjalan jika schema-nya tertinggal. `npx @nestjs/outbox status` memeriksanya di CI.
- **Jaga agar grace period lebih lama dari job terlama**, sehingga `SIGTERM` saat deploy membiarkan email yang sedang dikirim selesai.
- **Pantau failed set dan dead letters.** Job yang telah menghabiskan percobaannya tetap berada di failed set BullMQ selama seminggu, dan pesan yang tidak dapat diserahkan outbox berpindah ke dead letters-nya. Buat peringatan untuk keduanya.
- **Pangkas data yang terus bertambah.** `sent_emails` bertambah satu baris per email, dan inbox outbox bertambah satu baris per pesan: hapus baris lama dari job terjadwal, dengan menyimpannya lebih lama dari jendela pengiriman ulang mana pun. Begitu catatan bertambah banyak, indeks `notes.updated_at` untuk query digest.
- **Kirim dengan kecepatan yang diizinkan provider Anda.** Worker BullMQ dapat menerima rate limit (lihat [Rate limiting](https://docs.bullmq.io/guide/rate-limiting) di dokumentasi BullMQ); `concurrency` saja membatasi pengiriman paralel, bukan pengiriman per detik.
- **Berikan lingkungan produksi pasangan kunci Observe-nya sendiri**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment proses API dan worker: `start:prod` dan `start:worker` tidak memuat `.env`. [NestJS Observe](/observability/dashboard) kemudian mencatat job email dan eksekusi cron digest sebagai job, lengkap dengan waktu tunggu queue, nomor percobaan, dan alasan kegagalan di samping durasinya, serta aturan **job silence** memberikan peringatan ketika job bernama tertentu, seperti digest, belum melapor lebih lama dari yang Anda izinkan. `ObserveModule` ditempatkan sebelum `BullModule` di dalam `imports`, sehingga job yang masih berjalan saat `SIGTERM` ketika deploy juga dilaporkan (lihat [Shutdown](/observability/sdk#shutdown)).

#### Langkah selanjutnya

- Verifikasi alamat email dan reset kata sandi, dengan mail yang disiapkan tutorial ini: [Autentikasi](/security/authentication#verifikasi-alamat-email).
- Terjemahkan email ke bahasa masing-masing pengguna: [Kirim dalam bahasa pelanggan](/application/mail#mengirim-dalam-bahasa-pelanggan).
- Jalankan job di PostgreSQL alih-alih Redis: [Backend yang dapat diganti](/application/queues#backend-pluggable-postgresql).
- Pelajari apa yang dijamin oleh outbox, dan bagaimana relay-nya berbagi pekerjaan antar instance: [Outbox](/reliability/outbox#jaminan-pengiriman).
- Jaga agar job terjadwal yang panjang tidak saling tumpang tindih, dan batasi penulisannya: [Distributed locks](/reliability/locks#jangan-biarkan-eksekusi-panjang-saling-tumpang-tindih).
