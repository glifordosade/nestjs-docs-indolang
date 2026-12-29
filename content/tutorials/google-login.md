### Tambahkan login Google ke API Node.js

Tambahkan Sign in with Google ke API Node.js dalam TypeScript dengan NestJS: verifikasi ID token Google, tautkan akun dengan aman, dan terbitkan JWT milik API itu sendiri.

API catatan pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication) membuat pengguna masuk dengan kata sandi. Tutorial ini menambahkan Google: aplikasi web atau seluler mendapatkan **ID token** dari library sign-in Google, lalu API memverifikasinya dan menjawab dengan access dan refresh token yang sama seperti masuk dengan kata sandi. Memverifikasi adalah bagian yang mudah. Bagian yang sulit adalah menentukan akun mana yang dimiliki oleh proses masuk Google tersebut.

Di akhir tutorial ini, API akan:

- Memverifikasi ID token Google dengan `JwtVerifier` dari [`@nestjs/authentication`](/security/authentication): signature terhadap kunci yang dipublikasikan Google, issuer, audience, dan masa kedaluwarsanya.
- Membuat akun pada saat pertama kali masuk, yang dicari kembali berdasarkan id Google untuk akun tersebut, bukan berdasarkan emailnya.
- Tidak pernah menyerahkan akun kata sandi kepada siapa pun yang masuk dengan Google menggunakan alamat tersebut, melainkan membiarkan pemiliknya menghubungkan Google.
- Tidak pernah memutuskan satu-satunya cara tersisa untuk masuk ke suatu akun.
- Membuktikan, terhadap PostgreSQL dan pengganti sementara (stand-in) untuk Google, bahwa sepuluh proses masuk pertama yang berjalan bersamaan hanya membuat satu akun.

Berikut adalah endpoint yang ditambahkan oleh tutorial ini:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/google` | [Masuk dengan ID token Google](/tutorials/google-login#masuk-dengan-id-token-google) |
| `GET /me/identities`, `POST /me/identities/google`, `DELETE /me/identities/google` | [Menghubungkan Google ke akun yang sudah ada](/tutorials/google-login#hubungkan-google-ke-akun-yang-sudah-ada) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-google-login](https://github.com/nestjs/example-google-login), lengkap dengan pengujian dan workflow CI-nya.

#### Mulai dari API catatan

Tutorial ini melanjutkan aplikasi selesai dari tutorial JWT, termasuk catatan-catatan di dalamnya: itulah hal yang diakses pengguna saat masuk. Jika Anda sudah membangunnya, lanjutkan bekerja di proyek tersebut beserta basis datanya. Jika belum, buat proyek dengan package dari tutorial JWT:

```bash
$ npm i -g @nestjs/cli
$ nest new notes-api --minimal
$ cd notes-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite @electric-sql/pglite
```

Kemudian ambil berkas-berkas berikut apa adanya dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication):

- seluruh isi `src/` (termasuk `src/notes/`) dan seluruh isi `test/`
- folder `drizzle/` beserta dua migrasinya, `drizzle.config.ts`, dan `vitest.config.e2e.ts`
- skrip `test:e2e` di `package.json`, serta `.env` dengan `DATABASE_URL` dan `JWT_SECRET`-nya, untuk container PostgreSQL dari tutorial JWT

Pertahankan migrasi yang ada: tutorial ini menambahkan migrasi ketiga ke basis data yang sama. Pada basis data baru, terapkan migrasi tersebut terlebih dahulu. Jika `drizzle-kit` menjawab bahwa `snapshot.json` "is not of the latest version", artinya migrasi tersebut dibuat oleh release candidate yang lebih lama: `drizzle-kit up` akan memperbaruinya.

```bash
$ npx drizzle-kit up
$ npx drizzle-kit migrate
```

#### Cara kerja sign-in Google untuk sebuah API

Library milik Google membuat pengguna masuk di sisi klien: [Google Identity Services](https://developers.google.com/identity/gsi/web/guides/overview) di web, [Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg) di Android, dan Google Sign-In di iOS. Library tersebut memberikan ID token: sebuah JWT yang ditandatangani oleh Google yang mencantumkan akun Google (`sub`), emailnya, status apakah Google telah memverifikasinya (`email_verified`), dan klien OAuth tujuan penerbitan token tersebut (`aud`). Klien mengirimkannya ke API satu kali, lalu selanjutnya menggunakan token milik API. API hanya mengambil kunci publik Google, dan tidak memerlukan client secret.

> info **Petunjuk** Aplikasi web yang di-render di server dan menyimpan pengguna dalam session cookie lebih cocok menggunakan [redirect flow](/security/authentication#tambahkan-sign-in-with-google) pada bab autentikasi, tempat browser diarahkan ke Google lalu kembali lagi. Alur tersebut selalu melakukan sign-in melalui session, itulah sebabnya API bearer-token ini tidak menggunakannya.

#### Siapkan klien Google OAuth

ID token diterbitkan untuk klien OAuth milik Anda di [Google Cloud console](https://console.cloud.google.com/):

1. Di **Google Auth Platform**, isi halaman **Branding**: nama aplikasi, email dukungan, halaman beranda, dan kebijakan privasi Anda.
2. Di halaman **Clients**, buat klien bertipe **Web application**.
3. Di bawah **Authorized JavaScript origins**, tambahkan origin aplikasi web yang menampilkan tombol tersebut, misalnya `https://app.example.com`. Untuk pengembangan lokal, tambahkan `http://localhost` dan `http://localhost:5173` dengan port aplikasi web Anda. Tombol tersebut memanggil balik di JavaScript, sehingga tidak memerlukan redirect URI.
4. Salin client ID yang berakhiran `.apps.googleusercontent.com`. API tidak memerlukan secret-nya.

Aplikasi seluler mendapatkan kliennya sendiri dalam proyek yang sama, sebagaimana dijelaskan dalam panduan Google untuk setiap platform. Credential Manager Android meminta token untuk client ID **web** (`setServerClientId()`), sehingga token tersebut mencantumkan klien web sebagai audience-nya. Cantumkan client ID lain yang menjadi tujuan penerbitan token aplikasi Anda di sebelah client ID web tersebut.

> warning **Peringatan** Tutorial ini ditulis dan diuji tanpa sign-in Google yang sesungguhnya. Setiap ID token di bawah ditandatangani oleh pengganti sementara (stand-in) untuk Google, dengan klaim Google, seperti pada bagian [pengujian](/tutorials/google-login#uji). Langkah-langkah konsol mengikuti dokumentasi Google pada saat penulisan. Verifier juga dijalankan terhadap rangkaian kunci Google yang asli, yang menolak token dari pengganti sementara tersebut.

Client ID dimasukkan ke dalam `.env`, dipisahkan dengan koma:

```bash
# Every OAuth client whose ID tokens the API accepts: the web client, then any mobile ones.
GOOGLE_CLIENT_IDS=1234567890-web.apps.googleusercontent.com
```

Schema konfigurasi mensyaratkan setidaknya satu ID, sehingga ID yang hilang akan menghentikan aplikasi saat startup. URL kunci Google memiliki nilai default yang hanya diubah oleh pengujian:

```typescript
@@filename(src/config)
// ...
export const envSchema = z.object({
  // ...
  // The OAuth client IDs whose Google ID tokens the API accepts, comma-separated.
  GOOGLE_CLIENT_IDS: z
    .string()
    .transform((value) => value.split(',').map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.string()).min(1)),
  // Google's signing keys. The tests serve their own.
  GOOGLE_JWKS_URL: z.url().default('https://www.googleapis.com/oauth2/v3/certs'),
});
// ...
```

#### Simpan identitas, bukan email

Google mengidentifikasi sebuah akun melalui klaim `sub`-nya, yang tidak pernah digunakan kembali. Email sebuah akun dapat berubah, dan suatu alamat nantinya bisa menjadi milik akun Google lain. Oleh karena itu, tautan antara akun Google dan pengguna disimpan sebagai barisnya sendiri, dengan kunci berupa provider dan id akun tersebut dari provider. Pengguna yang dibuat melalui Google tidak memiliki kata sandi:

```typescript
@@filename(src/database/schema)
import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  // Null for an account created by signing in with Google.
  passwordHash: text('password_hash'),
  createdAt: at('created_at').notNull().defaultNow(),
});

// The accounts at other providers that sign a user in, found by the provider's id for them.
export const identities = pgTable(
  'identities',
  {
    provider: text('provider').notNull(),
    // Google's `sub`: stable for the life of the Google account, unlike its email.
    subject: text('subject').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // The address the provider reported, for display only.
    email: text('email'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    // One user per provider account: two first sign-ins can't create two users.
    primaryKey({ columns: [table.provider, table.subject] }),
    // One account per provider for each user.
    unique('identities_user_id_provider_key').on(table.userId, table.provider),
  ],
);

// ...
export type Note = typeof notes.$inferSelect;
export type Identity = typeof identities.$inferSelect;
```

Primary key memastikan PostgreSQL tidak pernah mengizinkan satu akun Google masuk ke dua pengguna berbeda, apa pun yang dilakukan kode. Unique constraint memberi setiap pengguna paling banyak satu akun Google, sehingga `DELETE /me/identities/google` merujuk pada satu tautan. Email pada `identities` hanya menampilkan kepada pengguna akun mana yang terhubung; tidak ada pencarian yang dilakukan berdasarkan email tersebut.

Hasilkan migrasi, lalu terapkan. Migrasi ini membuat `password_hash` menjadi nullable dan membuat tabelnya; pengguna yang sudah ada tetap menyimpan kata sandi mereka:

```bash
$ npx drizzle-kit generate --name=identities
$ npx drizzle-kit migrate
```

Repository pengguna mencari pengguna berdasarkan identitas, dan membuat pengguna Google beserta identitasnya dalam satu transaksi:

```typescript
@@filename(src/users/users.repository)
import { and, eq } from 'drizzle-orm';
import { identities, users } from '../database/schema.js';
// ...

  /** For password sign-in only. `passwordHash` is null for an account created with Google. */
  async findCredentials(email: string): Promise<{ user: User; passwordHash: string | null } | null> {
    // ...
  }

  /** The user that a provider's account signs in. */
  async findByIdentity(provider: string, subject: string): Promise<User | null> {
    const [user] = await this.db
      .select(columns)
      .from(identities)
      .innerJoin(users, eq(users.id, identities.userId))
      .where(and(eq(identities.provider, provider), eq(identities.subject, subject)));
    return user ?? null;
  }

  /** A new user without a password, linked to a provider's account, or `null` when the email is taken. */
  createWithIdentity(email: string, provider: string, subject: string): Promise<User | null> {
    return this.db.transaction(async (tx) => {
      // A concurrent insert of the same email makes this wait for its transaction,
      // and then insert nothing if that one committed.
      const [user] = await tx
        .insert(users)
        .values({ email: normalize(email) })
        .onConflictDoNothing({ target: users.email })
        .returning(columns);
      if (!user) {
        return null;
      }
      await tx.insert(identities).values({ provider, subject, userId: user.id, email });
      return user;
    });
  }
```

Pada email yang sudah terpakai, `ON CONFLICT DO NOTHING` tidak mengembalikan baris dan pemanggil menentukan apa artinya. Pelanggaran unique constraint justru akan membatalkan transaksi dan menjawab dengan 500.

Pengguna tanpa kata sandi tidak boleh pernah masuk menggunakan kata sandi. `PasswordHasher.verify()` sudah menangani hash yang kosong: ia memeriksa hash dummy dan menjawab `false`, sama seperti untuk email yang tidak dikenal. `CredentialsService.verify()` hanya memerlukan pemeriksaan yang kini diminta oleh TypeScript:

```typescript
@@filename(src/auth/credentials.service)
  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.usersRepository.findCredentials(email);
    // With no account, verify() checks a dummy hash, so the response
    // time doesn't reveal which emails are registered.
    // The same goes for an account created with Google, which has no password.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found?.passwordHash) {
      return null;
    }
    // ...
  }
```

Upaya masuk menggunakan kata sandi ke akun Google akan mendapat respons 401 yang sama, dalam waktu yang sama, seperti upaya masuk untuk alamat yang tidak terdaftar.

#### Verifikasi ID token Google

Google memublikasikan kunci penandatanganannya sebagai JSON Web Key Set (JWKS). `JwksClient` mengambil dan menyimpannya di cache, lalu mengambilnya kembali saat sebuah token mencantumkan kunci yang tidak dikenalnya (Google merotasi kunci-kuncinya). `JwtVerifier` memeriksa signature terhadap kunci tersebut, beserta issuer, audience, dan masa kedaluwarsanya. Ini adalah verifier yang digunakan `JwtBearerProvider` untuk token dari issuer lain (lihat [Menerbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile)):

```typescript
@@filename(src/auth/google-id-token.verifier)
import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwksClient, JwtError, JwtVerifier } from '@nestjs/authentication';
import type { Env } from '../config.js';

/** What the API takes from a verified Google ID token. */
export interface GoogleAccount {
  /** Google's id for the account: stable, never reused. */
  subject: string;
  email?: string;
  /** Whether Google verified that the account owns `email`. */
  emailVerified: boolean;
}

// Google documents both values of `iss` for its ID tokens.
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

@Injectable()
export class GoogleIdTokenVerifier {
  private readonly logger = new Logger(GoogleIdTokenVerifier.name);
  private readonly verifier: JwtVerifier;

  constructor(config: ConfigService<Env, true>) {
    this.verifier = new JwtVerifier({
      jwks: new JwksClient(config.get('GOOGLE_JWKS_URL', { infer: true })),
      // A token must name one of them.
      issuer: GOOGLE_ISSUERS,
      // Tokens issued to any other client of Google's are refused.
      audience: config.get('GOOGLE_CLIENT_IDS', { infer: true }),
      required: ['exp', 'sub'],
      // Google's clock and this server's are never quite the same.
      clockTolerance: '30s',
    });
  }

  async verify(idToken: string): Promise<GoogleAccount> {
    try {
      const claims = await this.verifier.verify(idToken);
      return {
        subject: claims.sub!,
        email: typeof claims.email === 'string' ? claims.email : undefined,
        emailVerified: claims.email_verified === true,
      };
    } catch (error) {
      if (error instanceof JwtError) {
        throw new UnauthorizedException(`Invalid Google ID token: ${error.message}`);
      }
      // Google's keys couldn't be fetched: not the client's fault, and worth retrying.
      this.logger.error('Google ID token verification failed', error);
      throw new ServiceUnavailableException('Google sign-in is unavailable');
    }
  }
}
```

- **Audience adalah client ID Anda.** Google menandatangani ID token setiap aplikasi dengan kunci yang sama. Tanpa pemeriksaan ini, token yang diberikan browser pengguna ke situs lain bisa membuat mereka masuk di sini, itulah sebabnya `JwtVerifier` menolak `jwks` tanpa `audience`.
- **Kedua issuer milik Google.** Google mendokumentasikan `https://accounts.google.com` maupun `accounts.google.com` sebagai `iss` pada ID token. Opsi `issuer` menerima daftar nilai yang diizinkan (di `@nestjs/authentication` 0.1.8 ke atas), dan token yang mencantumkan issuer lain akan ditolak.
- **Token yang buruk menghasilkan 401, gangguan menghasilkan 503.** `JwtError` menjelaskan alasan kegagalan sebuah token. Saat kunci Google tidak dapat diambil, klien sebaiknya mencoba lagi nanti, bukan mengeluarkan pengguna.

> info **Petunjuk** ID token berlaku selama sekitar satu jam, dan siapa pun yang menyalinnya dapat menukarkannya di sini hingga waktu tersebut habis. Library Google menyisipkan `nonce` milik Anda ke dalam token (opsi `nonce` pada pemanggilan `initialize()` di web, `setNonce()` di Android). API yang menerbitkan nonce acak untuk setiap proses masuk dan menerima masing-masing satu kali dapat menghentikan serangan replay; `verify()` mengembalikan semua klaim, sehingga pemeriksaannya cukup berupa perbandingan `claims.nonce`. Hal ini membutuhkan endpoint dan tabelnya sendiri, sehingga tutorial ini tidak menyertakannya.

#### Masuk dengan ID token Google

Token yang telah diverifikasi mengarah pada salah satu dari tiga kasus: akun Google sudah tertaut ke seorang pengguna, belum tertaut dan alamatnya masih kosong, atau belum tertaut dan alamatnya sudah dimiliki oleh suatu akun:

```typescript
@@filename(src/auth/google-sign-in.service)
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';
import type { GoogleAccount } from './google-id-token.verifier.js';

@Injectable()
export class GoogleSignInService {
  constructor(private readonly usersRepository: UsersRepository) {}

  /** The user a Google account signs in, created on its first sign-in. */
  async signIn(google: GoogleAccount): Promise<User> {
    const linked = await this.usersRepository.findByIdentity('google', google.subject);
    if (linked) {
      return linked;
    }
    // A first sign-in. The email becomes the account's, so it must be one Google verified.
    if (!google.email || !google.emailVerified) {
      throw new ForbiddenException('Google has not verified the email address of this account');
    }
    const created = await this.usersRepository.createWithIdentity(google.email, 'google', google.subject);
    if (created) {
      return created;
    }
    // The email is taken. A concurrent first sign-in with this Google account may have
    // just taken it, and then that user is this one.
    const raced = await this.usersRepository.findByIdentity('google', google.subject);
    if (raced) {
      return raced;
    }
    // Someone signed up with this email and a password. Linking now would let them in too.
    throw new ConflictException({
      message: 'An account with this email exists: sign in with its password, then connect Google',
      error: 'Conflict',
      statusCode: 409,
      errorCode: 'link_required',
    });
  }
}
```

Akun Google yang sudah pernah masuk akan masuk ke penggunanya apa pun emailnya saat ini. Proses masuk pertama hanya membuat pengguna dengan alamat yang telah diverifikasi Google; alamat yang belum diverifikasi bisa saja milik orang lain, sehingga akan mendapatkan respons 403.

##### Cegah pre-hijacking akun

Menautkan berdasarkan alamat akan menyerahkan akun kepada penyerang di sini, karena tutorial JWT tidak pernah memeriksa apakah pengguna benar-benar memiliki alamat yang mereka gunakan saat mendaftar. Seseorang mendaftar terlebih dahulu dengan `ada@gmail.com` dan kata sandi pilihannya. Ketika Ada nantinya masuk dengan Google, ia akan masuk ke akun tersebut, menyimpan catatannya di sana, sementara penyerang masih memegang kata sandinya. Inilah yang disebut pre-hijacking akun.

Oleh karena itu, proses masuk tersebut mendapatkan respons 409 dengan `errorCode` bernilai `link_required`: klien meminta pengguna untuk masuk dengan kata sandi mereka, lalu menghubungkan Google. Jawaban ini mengungkapkan bahwa alamat tersebut memiliki akun, tetapi hanya kepada seseorang yang telah diverifikasi oleh Google. Jika pemilik aslinya tidak pernah menetapkan kata sandi tersebut, berarti orang lain yang melakukannya, dan [reset kata sandi](/security/authentication#atur-ulang-kata-sandi-yang-terlupa) akan mengembalikan akun tersebut kepada mereka. API yang [memverifikasi alamat email](/security/authentication#verifikasi-alamat-email) dapat menautkan akun yang alamatnya telah diverifikasi oleh kedua belah pihak, seperti yang dilakukan pada bab autentikasi.

##### Dua kali masuk pertama secara bersamaan

Klik ganda mengirim dua permintaan masuk pertama untuk satu akun Google. Keduanya tidak menemukan identitas dan menyisipkan pengguna dengan email yang sama; PostgreSQL membuat penyisipan kedua menunggu transaksi pertama, lalu tidak menyisipkan apa pun. Request kedua membaca identitas tersebut lagi dan masuk ke pengguna yang dibuat oleh request pertama. Tanpa pembacaan tersebut, API akan menjawab 409, seolah-olah orang asing memiliki alamat itu.

##### Route

Body request membawa token ID sebagai `credential`, nama yang digunakan oleh library web Google:

```typescript
@@filename(src/auth/auth.schemas)
// ...
// What Google's sign-in libraries hand the client: a signed JWT, a little over 1 KB.
const credential = z.string().min(1).max(4096);

export const googleSignInSchema = z.object({ credential });
export type GoogleSignInDto = z.infer<typeof googleSignInSchema>;

export const connectGoogleSchema = z.object({ credential, password: z.string().max(128) });
export type ConnectGoogleDto = z.infer<typeof connectGoogleSchema>;
```

Controller memverifikasi token, mencari pengguna, dan menerbitkan token dengan `TokenService`, seperti yang dilakukan `POST /auth/token`:

```typescript
@@filename(src/auth/google-auth.controller)
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { ApiSecurity } from '@nestjs/swagger';
import { Throttle, minutes } from '@nestjs/throttler';
import { googleSignInSchema, type GoogleSignInDto } from './auth.schemas.js';
import { GoogleIdTokenVerifier } from './google-id-token.verifier.js';
import { GoogleSignInService } from './google-sign-in.service.js';

@Public()
@ApiSecurity({})
@Controller('auth/google')
export class GoogleAuthController {
  constructor(
    private readonly googleIdTokenVerifier: GoogleIdTokenVerifier,
    private readonly googleSignInService: GoogleSignInService,
    private readonly tokenService: TokenService,
  ) {}

  // The same tokens as POST /auth/token, for a Google ID token.
  @Throttle({ default: { limit: 30, ttl: minutes(15) } })
  @Post()
  @HttpCode(200)
  async signIn(@Body({ schema: googleSignInSchema }) body: GoogleSignInDto) {
    const google = await this.googleIdTokenVerifier.verify(body.credential);
    const user = await this.googleSignInService.signIn(google);
    return this.tokenService.issue(user.id, { method: 'oidc:google' });
  }
}
```

Token tersebut adalah milik API sendiri, jadi route catatan dan `POST /auth/token/refresh` tidak peduli bagaimana pengguna masuk. Route ini memiliki rate limit sendiri, karena batas `account` menghitung per email di dalam body request, sedangkan body ini tidak memilikinya. Token ID adalah kredensial, jadi tambahkan `credential` ke daftar `redact` logger di `main.ts`:

```typescript
@@filename(src/main)
// ...
  logger: new ConsoleLogger({
    // ...
    redact: ['password', 'authorization', 'accessToken', 'refreshToken', 'credential'],
  }),
// ...
```

Registrasi module akan dibahas pada bagian berikutnya.

#### Hubungkan Google ke akun yang sudah ada

Pengguna yang sudah masuk menghubungkan Google dari halaman akun mereka: aplikasi web menampilkan tombol yang sama, dan mengirim token ID ke `POST /me/identities/google`. Pencocokan email tidak diperlukan, karena access token membuktikan akun aplikasi dan token ID membuktikan akun Google. Kata sandi diperlukan: menghubungkan akun menambah cara masuk permanen, dan access token yang dicuri selama masa berlakunya 15 menit tidak boleh cukup untuk menambahkan akun Google milik pencuri. Repository menampilkan daftar, menautkan, dan melepas tautan:

```typescript
@@filename(src/users/identities.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, exists, isNotNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { identities, users, type Identity } from '../database/schema.js';

export type ConnectedAccount = Pick<Identity, 'provider' | 'email' | 'createdAt'>;

const columns = { provider: identities.provider, email: identities.email, createdAt: identities.createdAt };

/** The provider accounts connected to a user. */
@Injectable()
export class IdentitiesRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  list(userId: string): Promise<ConnectedAccount[]> {
    return this.db.select(columns).from(identities).where(eq(identities.userId, userId)).orderBy(asc(identities.provider));
  }

  /** Whose the provider account is: the user it is linked to, or `undefined`. */
  async ownerOf(provider: string, subject: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ userId: identities.userId })
      .from(identities)
      .where(and(eq(identities.provider, provider), eq(identities.subject, subject)));
    return row?.userId;
  }

  /** Whether the link was made: not when the provider account, or the user's account at the provider, is linked already. */
  async link(userId: string, provider: string, subject: string, email?: string): Promise<boolean> {
    // The constraints decide, so of two concurrent links of one account, one succeeds.
    const linked = await this.db
      .insert(identities)
      .values({ userId, provider, subject, email })
      .onConflictDoNothing()
      .returning({ provider: identities.provider });
    return linked.length > 0;
  }

  /** Whether the link was removed. Never the user's last way to sign in: a user without a password keeps it. */
  async unlink(userId: string, provider: string): Promise<boolean> {
    const hasPassword = this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), isNotNull(users.passwordHash)));
    // One statement: the check and the delete can't be separated by another request.
    const removed = await this.db
      .delete(identities)
      .where(and(eq(identities.userId, userId), eq(identities.provider, provider), exists(hasPassword)))
      .returning({ provider: identities.provider });
    return removed.length > 0;
  }
}
```

`UsersModule` menyediakannya, dan mengekspornya bersama `UsersRepository`:

```typescript
@@filename(src/users/users.module)
import { Module } from '@nestjs/common';
import { IdentitiesRepository } from './identities.repository.js';
import { MeController } from './me.controller.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [MeController],
  providers: [UsersRepository, IdentitiesRepository],
  exports: [UsersRepository, IdentitiesRepository],
})
export class UsersModule {}
```

Service memeriksa kata sandi, dan mengubah apa yang diubah oleh pernyataan SQL menjadi respons:

```typescript
@@filename(src/auth/identities.service)
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { User } from '../users/user.js';
import { IdentitiesRepository } from '../users/identities.repository.js';
import { CredentialsService } from './credentials.service.js';
import type { GoogleAccount } from './google-id-token.verifier.js';

@Injectable()
export class IdentitiesService {
  constructor(
    private readonly identitiesRepository: IdentitiesRepository,
    private readonly credentialsService: CredentialsService,
  ) {}

  /** Links a Google account to a signed-in user who confirmed their password. */
  async connectGoogle(user: User, password: string, google: GoogleAccount): Promise<void> {
    if (!(await this.credentialsService.verify(user.email, password))) {
      throw new ForbiddenException('Wrong password');
    }
    if (await this.identitiesRepository.link(user.id, 'google', google.subject, google.email)) {
      return;
    }
    // Not linked: the Google account is this user's already (a retry), someone else's,
    // or this user has another one.
    const owner = await this.identitiesRepository.ownerOf('google', google.subject);
    if (owner !== user.id) {
      throw new ConflictException(
        owner ? 'This Google account is connected to another account' : 'Disconnect your other Google account first',
      );
    }
  }

  async disconnectGoogle(userId: string): Promise<void> {
    if (await this.identitiesRepository.unlink(userId, 'google')) {
      return;
    }
    const accounts = await this.identitiesRepository.list(userId);
    if (!accounts.some(({ provider }) => provider === 'google')) {
      throw new NotFoundException('Google is not connected');
    }
    throw new ConflictException('Google is the only way to sign in to this account');
  }
}
```

- **Penyisipan yang menentukan.** Dua pengguna yang menghubungkan akun Google yang sama secara bersamaan sama-sama akan lolos pemeriksaan yang membaca terlebih dahulu; primary key hanya mengizinkan satu penyisipan. Pembacaan setelah penyisipan yang ditolak hanya memilih jawaban.
- **Kata sandi yang salah menghasilkan 403.** Kode 401 akan memberi tahu klien bahwa access token-nya tidak valid dan menyuruh mengeluarkan pengguna.
- **Cara masuk terakhir harus tetap ada.** Melepas tautan Google dari pengguna tanpa kata sandi akan mengunci mereka dari catatan mereka. Kondisi ini menjadi bagian dari `DELETE`, sehingga tidak ada yang bisa berubah di antaranya, dan pengguna tersebut mendapatkan 409.

Controller berada di balik guard autentikasi global, seperti `GET /me`:

```typescript
@@filename(src/auth/identities.controller)
import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Throttle, minutes } from '@nestjs/throttler';
import type { User } from '../users/user.js';
import { IdentitiesRepository } from '../users/identities.repository.js';
import { connectGoogleSchema, type ConnectGoogleDto } from './auth.schemas.js';
import { GoogleIdTokenVerifier } from './google-id-token.verifier.js';
import { IdentitiesService } from './identities.service.js';

@Controller('me/identities')
export class IdentitiesController {
  constructor(
    private readonly identitiesRepository: IdentitiesRepository,
    private readonly googleIdTokenVerifier: GoogleIdTokenVerifier,
    private readonly identitiesService: IdentitiesService,
  ) {}

  @Get()
  list(@CurrentUser('id') userId: string) {
    return this.identitiesRepository.list(userId);
  }

  // It checks a password, so it's limited like sign-in.
  @Throttle({ default: { limit: 5, ttl: minutes(15) } })
  @Post('google')
  @HttpCode(204)
  async connect(@CurrentUser() user: User, @Body({ schema: connectGoogleSchema }) body: ConnectGoogleDto) {
    const google = await this.googleIdTokenVerifier.verify(body.credential);
    await this.identitiesService.connectGoogle(user, body.password, google);
  }

  @Delete('google')
  @HttpCode(204)
  disconnect(@CurrentUser('id') userId: string) {
    return this.identitiesService.disconnectGoogle(userId);
  }
}
```

Daftarkan kedua controller dan provider baru di `AuthModule`:

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { DrizzleRefreshTokenStore } from './drizzle-refresh-token.store.js';
import { GoogleAuthController } from './google-auth.controller.js';
import { GoogleIdTokenVerifier } from './google-id-token.verifier.js';
import { GoogleSignInService } from './google-sign-in.service.js';
import { IdentitiesController } from './identities.controller.js';
import { IdentitiesService } from './identities.service.js';
import { JwtAuth } from './jwt-auth.provider.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController, GoogleAuthController, IdentitiesController],
  providers: [
    JwtAuth,
    CredentialsService,
    DrizzleRefreshTokenStore,
    GoogleIdTokenVerifier,
    GoogleSignInService,
    IdentitiesService,
  ],
})
export class AuthModule {}
```

#### Tambahkan tombol Masuk dengan Google

Di web, Google Identity Services merender tombol, memasukkan pengguna, dan memanggil fungsi Anda dengan token ID. Halaman minimal dari aplikasi web mengirimkannya ke API:

```html
@@filename(web/index.html)
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Notes: sign in</title>
    <script src="https://accounts.google.com/gsi/client" async></script>
  </head>
  <body>
    <div id="google-button"></div>
    <p id="status"></p>
    <script>
      const API_URL = 'http://localhost:3000';
      const GOOGLE_CLIENT_ID = 'YOUR_WEB_CLIENT_ID.apps.googleusercontent.com';
      const status = document.getElementById('status');

      // Google calls this with the ID token, as `credential`, once the user picks an account.
      async function signIn({ credential }) {
        const res = await fetch(`${API_URL}/auth/google`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ credential }),
        });
        const body = await res.json();
        if (!res.ok) {
          // 409 with errorCode "link_required": show the password form, then connect Google.
          status.textContent = body.message;
          return;
        }
        // Keep the tokens in memory, and send the access token as a bearer token.
        const me = await fetch(`${API_URL}/me`, { headers: { authorization: `Bearer ${body.accessToken}` } });
        status.textContent = `Signed in as ${(await me.json()).email}`;
      }

      window.onload = () => {
        google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: signIn });
        google.accounts.id.renderButton(document.getElementById('google-button'), { theme: 'outline', size: 'large' });
      };
    </script>
  </body>
</html>
```

Halaman ini milik aplikasi web, pada origin-nya sendiri: [header keamanan](/tutorials/rest-api-jwt-authentication#menetapkan-header-keamanan-dan-cors) milik API hanya mengizinkan skrip milik API sendiri, sedangkan skrip dan popup Google bukan keduanya. Sajikan halaman tersebut pada origin yang terdaftar di klien Google, menggunakan server berkas statis apa pun:

```bash
$ python3 -m http.server 5173 -d web
```

API hanya menerima request browser dari `CORS_ORIGINS`, jadi tambahkan origin tersebut ke `.env`:

```bash
CORS_ORIGINS=http://localhost:5173
```

#### Coba jalankan

Jalankan aplikasi:

```bash
$ npm run start
```

Token ID dalam sesi ini dibuat oleh skrip kecil yang melakukan hal yang sama seperti pengujian: skrip tersebut menyajikan key set pada port lokal, yang dituju oleh `GOOGLE_JWKS_URL`, dan menandatangani token dengan klaim Google, beberapa di antaranya sengaja salah. Dengan klien sungguhan, catat `credential` di callback tombol. Proses masuk pertama membuat akun dan menjawab dengan token milik API (dipersingkat di sini dan di bawah):

```bash
$ ADA_ID_TOKEN=eyJhbGciOiJSUzI1NiIs...
$ curl localhost:3000/auth/google --json "{\"credential\":\"$ADA_ID_TOKEN\"}"
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"0-dGAu7qrLSPwU-J...","expiresIn":900}
```

Access token berfungsi seperti masuk dengan kata sandi. Akun ini tidak memiliki kata sandi, dan Google tidak dapat dilepas tautannya darinya:

```bash
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ curl localhost:3000/notes -H "$ADA" --json '{"title":"Signed in with Google"}'
{"id":"b17693fc-a303-4e64-9367-76fa453ad921","ownerId":"8fe2d2a6-8f15-4398-8356-e6360603446d","title":"Signed in with Google","body":"","createdAt":"2026-11-23T18:50:09.352Z","updatedAt":"2026-11-23T18:50:09.352Z"}
$ curl localhost:3000/me/identities -H "$ADA"
[{"provider":"google","email":"ada@gmail.com","createdAt":"2026-11-23T18:50:09.289Z"}]
$ curl localhost:3000/auth/token --json '{"email":"ada@gmail.com","password":"correct horse battery"}'
{"message":"Invalid email or password","error":"Unauthorized","statusCode":401}
$ curl -X DELETE localhost:3000/me/identities/google -H "$ADA"
{"message":"Google is the only way to sign in to this account","error":"Conflict","statusCode":409}
```

Bob mendaftar dengan kata sandi. Proses masuk Google pertamanya, dengan alamat yang sama, tidak ditautkan ke akunnya. Setelah masuk dengan kata sandinya, ia menghubungkan Google, dan sejak saat itu Google dapat memasukkannya:

```bash
$ BOB_ID_TOKEN=eyJhbGciOiJSUzI1NiIs...
$ curl -i localhost:3000/auth/google --json "{\"credential\":\"$BOB_ID_TOKEN\"}"
HTTP/1.1 409 Conflict
{"message":"An account with this email exists: sign in with its password, then connect Google","error":"Conflict","statusCode":409,"errorCode":"link_required"}
$ BOB="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ curl localhost:3000/me/identities/google -H "$BOB" --json "{\"credential\":\"$BOB_ID_TOKEN\",\"password\":\"wrong\"}"
{"message":"Wrong password","error":"Forbidden","statusCode":403}
$ curl -i localhost:3000/me/identities/google -H "$BOB" --json "{\"credential\":\"$BOB_ID_TOKEN\",\"password\":\"correct horse battery\"}"
HTTP/1.1 204 No Content
$ curl localhost:3000/auth/google --json "{\"credential\":\"$BOB_ID_TOKEN\"}"
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"i0yexhWtKTqHsjxJ...","expiresIn":900}
```

Token yang diterbitkan untuk klien lain, token palsu, dan token dengan alamat yang tidak diverifikasi Google:

```bash
$ curl localhost:3000/auth/google --json "{\"credential\":\"$OTHER_CLIENTS_ID_TOKEN\"}"
{"message":"Invalid Google ID token: unexpected audience","error":"Unauthorized","statusCode":401}
$ curl localhost:3000/auth/google --json "{\"credential\":\"$FORGED_ID_TOKEN\"}"
{"message":"Invalid Google ID token: invalid signature","error":"Unauthorized","statusCode":401}
$ curl localhost:3000/auth/google --json "{\"credential\":\"$UNVERIFIED_EMAIL_ID_TOKEN\"}"
{"message":"Google has not verified the email address of this account","error":"Forbidden","statusCode":403}
```

Saat dimulai ulang dengan `GOOGLE_JWKS_URL` default, yaitu key set Google yang sebenarnya, API menolak token pengganti yang menyebutkan key yang tidak dimiliki Google:

```bash
$ curl localhost:3000/auth/google --json "{\"credential\":\"$ADA_ID_TOKEN\"}"
{"message":"Invalid Google ID token: no matching key","error":"Unauthorized","statusCode":401}
```

Dengan key set yang tidak dapat diambil, di sini `GOOGLE_JWKS_URL` pada port yang tidak mendengarkan apa pun, jawabannya adalah 503:

```bash
$ curl localhost:3000/auth/google --json "{\"credential\":\"$ADA_ID_TOKEN\"}"
{"message":"Google sign-in is unavailable","error":"Service Unavailable","statusCode":503}
```

API mencatat alasannya pada saat yang sama:

```bash
ERROR [GoogleIdTokenVerifier] Google ID token verification failed
ERROR [GoogleIdTokenVerifier] Error: JWKS http://127.0.0.1:3359/certs is unavailable: fetch failed
```

#### Uji

Pengujian berperan sebagai Google: mereka membuat pasangan kunci RSA, menyajikan bagian publiknya sebagai JWKS dari server HTTP lokal, dan menandatangani token ID dengan issuer dan klaim Google menggunakan `JwtSigner` dari `@nestjs/authentication`. Aplikasi menjalankan verifier aslinya terhadap key set tersebut; `JwksClient` hanya menerima `http` biasa pada alamat loopback. Tambahkan pengaturan tersebut ke lingkungan pengujian, yang juga dibutuhkan oleh pengujian PGlite:

```typescript
@@filename(vitest.config.e2e)
// ...
    env: {
      DATABASE_URL: 'postgres://unused-in-tests',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
      GOOGLE_CLIENT_IDS: 'web-client.apps.googleusercontent.com,mobile-client.apps.googleusercontent.com',
      // The key set test/google-login.e2e-spec.ts serves.
      GOOGLE_JWKS_URL: 'http://127.0.0.1:3351/certs',
    },
// ...
```

Kondisi race membutuhkan server PostgreSQL sungguhan dan pool, seperti pada [tutorial e-commerce](/tutorials/ecommerce-backend#uji):

```typescript
@@filename(test/google-login.e2e-spec)
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { JwtSigner, PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { identities, users } from '../src/database/schema.js';

// A real PostgreSQL with a pool, so concurrent sign-ins really race.
const url = process.env.TEST_DATABASE_URL;

// Stands in for Google: a key pair, and its public half served as a JWKS.
const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-key';

/** An ID token shaped like Google's, signed with the test key unless `key` says otherwise. */
function idToken(
  claims: { sub: string; email?: string; email_verified?: boolean },
  { key = google.privateKey as KeyObject, issuer = 'https://accounts.google.com', audience = 'web-client.apps.googleusercontent.com', now = Date.now } = {},
) {
  return new JwtSigner({ key, kid: KID, issuer, audience, ttl: '1h', now }).sign({ email_verified: true, ...claims });
}

describe.skipIf(!url)('Google login (e2e)', () => {
  const pool = new Pool({ connectionString: url, max: 20 });
  const db = drizzle({ client: pool });
  const jwks = createServer((_req, res) => {
    const jwk = google.publicKey.export({ format: 'jwk' });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'RS256', use: 'sig' }] }));
  });
  let app: NestNodeApplication;

  beforeAll(async () => {
    await new Promise<void>((resolve) => jwks.listen(3351, '127.0.0.1', resolve));
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, identities, refresh_tokens CASCADE`);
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
    await app.close(); // closes the pool too
    jwks.close();
  });

  let clients = 0;
  // Each request from an address of its own: sign-in and sign-up are rate-limited per IP address.
  const from = () => `10.0.0.${++clients}`;

  const signInWithGoogle = (credential: string) =>
    app.inject({ method: 'POST', url: '/auth/google', payload: { credential }, remoteAddress: from() });

  /** The user that a sign-in's access token belongs to. */
  async function me(signIn: { json<T>(): T }) {
    const { accessToken } = signIn.json<{ accessToken: string }>();
    const res = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${accessToken}` } });
    return res.json<{ id: string; email: string }>();
  }

  it('signs a new Google user up, then back in', async () => {
    const first = await signInWithGoogle(idToken({ sub: 'google-ada', email: 'Ada@gmail.com' }));
    expect(first.statusCode).toBe(200);
    const ada = await me(first);
    expect(ada.email).toBe('ada@gmail.com');

    // The other documented issuer, and another of the API's client IDs, work too.
    const again = await signInWithGoogle(
      idToken({ sub: 'google-ada' }, { issuer: 'accounts.google.com', audience: 'mobile-client.apps.googleusercontent.com' }),
    );
    expect(await me(again)).toEqual(ada);
  });

  it('refuses ID tokens that are not for this API', async () => {
    const tokens = {
      'unexpected audience': idToken({ sub: 'google-eve' }, { audience: 'someone-elses.apps.googleusercontent.com' }),
      'unexpected issuer': idToken({ sub: 'google-eve' }, { issuer: 'https://accounts.example.com' }),
      'token expired': idToken({ sub: 'google-eve' }, { now: () => Date.now() - 2 * 60 * 60 * 1000 }),
      'invalid signature': idToken({ sub: 'google-eve' }, { key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }),
    };
    for (const [reason, token] of Object.entries(tokens)) {
      const res = await signInWithGoogle(token);
      expect(res.json()).toMatchObject({ statusCode: 401, message: `Invalid Google ID token: ${reason}` });
    }
    const unverified = idToken({ sub: 'google-eve', email: 'mallory@example.com', email_verified: false });
    expect((await signInWithGoogle(unverified)).statusCode).toBe(403);
  });

  /** Signs up with a password, and returns the headers that authenticate as the new user. */
  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      remoteAddress: from(),
    });
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  it('never links a Google account to a password account by email', async () => {
    const headers = await signUp('bob@gmail.com');
    const credential = idToken({ sub: 'google-bob', email: 'bob@gmail.com' });

    const refused = await signInWithGoogle(credential);
    expect(refused.json()).toMatchObject({ statusCode: 409, errorCode: 'link_required' });

    const connect = (as: Record<string, string>, token: string, password = 'correct horse battery') =>
      app.inject({ method: 'POST', url: '/me/identities/google', headers: as, payload: { credential: token, password }, remoteAddress: from() });
    expect((await connect(headers, credential, 'a wrong guess')).statusCode).toBe(403);
    expect((await connect(headers, credential)).statusCode).toBe(204);
    expect((await connect(headers, credential)).statusCode).toBe(204); // a retry
    expect((await me(await signInWithGoogle(credential))).email).toBe('bob@gmail.com');

    // Bob's Google account is his, and he has one already.
    const taken = await connect(await signUp('dan@gmail.com'), credential);
    expect(taken.json().message).toBe('This Google account is connected to another account');
    const second = await connect(headers, idToken({ sub: 'google-bob-2' }));
    expect(second.json().message).toBe('Disconnect your other Google account first');

    // Bob has a password, so Google can go, once. Ada has nothing else.
    const disconnect = (as: Record<string, string>) => app.inject({ method: 'DELETE', url: '/me/identities/google', headers: as });
    expect((await disconnect(headers)).statusCode).toBe(204);
    expect((await disconnect(headers)).statusCode).toBe(404);
    const ada = await signInWithGoogle(idToken({ sub: 'google-ada' }));
    const asAda = { authorization: `Bearer ${ada.json<{ accessToken: string }>().accessToken}` };
    expect((await disconnect(asAda)).statusCode).toBe(409);
  });

  it('refuses a password sign-in to an account created with Google', async () => {
    const signIn = (email: string) =>
      app.inject({ method: 'POST', url: '/auth/token', payload: { email, password: 'any password at all' }, remoteAddress: from() });
    const created = await signIn('ada@gmail.com');
    expect(created.statusCode).toBe(401);
    expect(created.json()).toEqual((await signIn('nobody@gmail.com')).json());
  });

  it('creates one user when the same Google account signs in twice at once', async () => {
    const credential = idToken({ sub: 'google-carol', email: 'carol@gmail.com' });
    // Opens the pool's connections first, or the first request finishes while the others wait for theirs.
    await Promise.all(Array.from({ length: 10 }, () => pool.query('SELECT 1')));

    const results = await Promise.all(Array.from({ length: 10 }, () => signInWithGoogle(credential)));

    expect(results.map((res) => res.statusCode)).toEqual(Array(10).fill(200));
    const ids = new Set((await Promise.all(results.map(me))).map(({ id }) => id));
    expect(ids.size).toBe(1);
    expect(await db.$count(users, eq(users.email, 'carol@gmail.com'))).toBe(1);
    expect(await db.$count(identities, eq(identities.subject, 'google-carol'))).toBe(1);
  });
});
```

Pengujian race sengaja membuka koneksi pool terlebih dahulu. Tanpa itu, request pertama mengambil satu koneksi yang terbuka dan selesai sebelum yang lain terhubung, sehingga tidak ada race yang terjadi: pengujian tetap lolos meskipun pembacaan kedua dihapus dari `signIn()`. Dengan langkah ini, kesepuluh request tidak menemukan identitas, dan menghapus pembacaan tersebut membuat sembilan di antaranya menjawab 409.

Buat basis data pengujian sekali, lalu jalankan berkas pengujian satu per satu, karena dua di antaranya mengosongkan tabel dari basis data yang sama:

```bash
$ docker exec notes-db psql -U postgres -c "CREATE DATABASE notes_test"
$ TEST_DATABASE_URL=postgres://postgres:notes@localhost:5432/notes_test npm run test:e2e -- --no-file-parallelism

 Test Files  3 passed (3)
      Tests  13 passed (13)
```

#### Daftar periksa produksi

Semua hal dalam [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Untuk masuk dengan Google:

- **Cantumkan hanya ID klien produksi Anda sendiri** di `GOOGLE_CLIENT_IDS`, serta origin produksi Anda, dengan `https://`, di klien Google dan di `CORS_ORIGINS`.
- **Biarkan API menjangkau `www.googleapis.com` melalui HTTPS.** Kunci di-cache selama 10 menit, dan kunci terakhir yang diambil tetap digunakan saat pembaruan gagal; jika tidak ada sama sekali, route menjawab 503.
- **Tambahkan reset kata sandi sebelum peluncuran**, sehingga pemilik alamat yang didaftarkan orang lain dapat mengambil alih akun kembali, dan pengguna Google dapat menambahkan kata sandi. Lihat [Reset kata sandi yang terlupa](/security/authentication#atur-ulang-kata-sandi-yang-terlupa).
- **Berikan produksi pasangan kunci Observe-nya sendiri**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. Lalu pantau kegagalan route tersebut: rilis seluler yang meminta token dari Google untuk ID klien yang tidak tercantum oleh API akan muncul sebagai 401 di `POST /auth/google`, dan [NestJS Observe](/observability/overview) mencatat request per route beserta tingkat kegagalannya, sehingga kenaikannya terlihat jelas.

#### Langkah selanjutnya

- Hentikan token ID yang diputar ulang (replay) dengan nonce, seperti yang dijelaskan pada petunjuk di [Verifikasi token ID Google](/tutorials/google-login#verifikasi-id-token-google).
- Izinkan hanya akun Google Workspace perusahaan Anda: token mereka membawa domain sebagai `hd`, yang dikembalikan oleh `verify()` bersama klaim lainnya.
- Masuk ke aplikasi web yang dirender di server dengan Google, melalui cookie sesi: [Tambahkan "Masuk dengan Google"](/security/authentication#tambahkan-sign-in-with-google).
- Verifikasi alamat email saat pendaftaran: [Verifikasi alamat email](/security/authentication#verifikasi-alamat-email).
- Lihat proses masuk dan kegagalannya di produksi: [Observability](/observability/overview).
