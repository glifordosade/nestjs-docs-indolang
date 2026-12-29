### Autentikasi

`@nestjs/authentication` melakukan proses masuk bagi pengguna dan memberi tahu bagian lain dari aplikasi Anda siapa mereka. Package ini mendaftarkan sebuah global guard, menyediakan decorator serta konteks yang dapat di-inject untuk membaca pengguna saat ini, dan menyertakan bagian-bagian yang dibutuhkan setiap alur sign-in: session sisi server, hashing kata sandi, verifikasi email dan tautan reset kata sandi, autentikasi dua faktor TOTP, magic link, OpenID Connect, access token dan refresh token, serta API key. Semuanya dibangun di atas fitur bawaan Node.js, dan menyimpan state-nya di database Anda melalui store yang Anda tulis berdasarkan interface yang didokumentasikan, dilengkapi pengujian dari package tersebut untuk memeriksanya. Anda menulis hal yang hanya diketahui aplikasi Anda: cara memuat pengguna, route mana yang bersifat publik, dan endpoint untuk alur sign-in Anda.

> info **Petunjuk** Untuk API lengkap yang dibangun di atas sign-in berbasis token, dari proyek kosong hingga produksi, ikuti [Membangun REST API dengan autentikasi JWT di Node.js](/tutorials/rest-api-jwt-authentication).

Dalam tutorial ini, Anda akan menambahkan sign-in ke API sebuah toko daring untuk makanan dan perlengkapan kucing. Di akhir tutorial, API tersebut akan:

- Memasukkan pelanggan menggunakan kata sandi, dengan Google, atau dengan tautan yang dikirim melalui email, dan menjaga aplikasi web tetap masuk menggunakan cookie session.
- Mengonfirmasi alamat email pelanggan, dan memungkinkan mereka mengatur ulang kata sandi yang terlupa.
- Memberikan bearer token berumur pendek dan refresh token yang berotasi kepada aplikasi seluler.
- Menawarkan autentikasi dua faktor dengan aplikasi autentikator, dan mewajibkannya untuk mengubah alamat email akun.
- Memungkinkan pelanggan melihat di mana saja mereka sedang masuk, dan keluar dari semua perangkat.
- Membatasi seberapa cepat siapa pun dapat menebak kata sandi.
- Menyimpan session, token, dan tautan yang tertunda di PostgreSQL, melalui Drizzle (atau TypeORM).
- Memungkinkan sistem mitra dan skrip pelanggan memanggil API menggunakan key yang dibuat dan dicabut sendiri oleh pelanggan.

Berikut adalah endpoint yang akan Anda bangun, beserta bagian yang menambahkan masing-masing endpoint tersebut:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/sign-in` | [Tambahkan sign-up dan sign-in](/security/authentication#tambahkan-pendaftaran-dan-masuk) |
| `POST /auth/email/verify`, `POST /auth/email/verification` | [Verifikasi alamat email](/security/authentication#verifikasi-alamat-email) |
| `POST /auth/password/forgot`, `POST /auth/password/reset` | [Atur ulang kata sandi yang terlupa](/security/authentication#atur-ulang-kata-sandi-yang-terlupa) |
| `GET /me`, `GET /orders`, `POST /orders` | [Baca pengguna saat ini](/security/authentication#membaca-pengguna-saat-ini) |
| `POST /auth/token`, `POST /auth/token/refresh` | [Terbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile) |
| `POST /auth/mfa/enroll`, `POST /auth/mfa/replace`, `POST /auth/mfa/confirm`, `POST /auth/mfa/verify`, `PATCH /me/email` | [Tambahkan autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor) |
| `GET /auth/oidc/google/login`, `GET /auth/oidc/google/callback` | [Tambahkan "Masuk dengan Google"](/security/authentication#tambahkan-sign-in-with-google) |
| `POST /auth/passkeys/registration/options`, `POST /auth/passkeys/registration`, `POST /auth/passkeys/authentication/options`, `POST /auth/passkeys/authentication`, `GET /auth/passkeys`, `DELETE /auth/passkeys/:id` | [Tambahkan sign-in passkey](/security/authentication#tambahkan-sign-in-dengan-passkey) |
| `POST /auth/magic-link`, `POST /auth/magic-link/consume` | [Tambahkan sign-in magic-link](/security/authentication#tambahkan-sign-in-dengan-magic-link) |
| `POST /auth/magic-link/code`, `POST /auth/token/code` | [Tambahkan kode sign-in ke email magic-link](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link) |
| `POST /auth/magic-link/hand-off`, `POST /auth/token/handoff` | [Serahkan magic link ke aplikasi seluler](/security/authentication#serahkan-magic-link-ke-aplikasi-seluler) |
| `POST /auth/password/reset/code` | [Tambahkan kode ke email reset kata sandi](/security/authentication#tambahkan-kode-ke-email-reset-kata-sandi) |
| `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sign-out`, `POST /auth/sign-out-everywhere`, `POST /auth/token/revoke` | [Biarkan pelanggan mengelola session mereka](/security/authentication#izinkan-pelanggan-mengelola-sesi-mereka) |
| `POST /auth/api-keys`, `GET /auth/api-keys`, `DELETE /auth/api-keys/:id` | [Terbitkan API key untuk mitra](/security/authentication#terbitkan-api-key-untuk-mitra) |

#### Instalasi

Pasang package tersebut:

```bash
$ npm i --save @nestjs/authentication
```

Body request divalidasi dengan apa pun yang sudah digunakan aplikasi Anda. Setiap DTO di halaman ini tersedia dalam dua versi, yaitu sebagai class dengan decorator dan sebagai Zod schema, jadi pilih gaya yang Anda gunakan dan lewati bagian lainnya.

Tutorial ini menyimpan pengguna di dalam memori, di balik sebuah class `UsersRepository`. Ganti isi method-nya dengan Prisma, Drizzle, TypeORM, atau apa pun yang digunakan aplikasi Anda; bagian kode lainnya hanya melihat objek `User` biasa. State autentikasi (session, token, autentikator, tautan yang tertunda) dipindahkan ke PostgreSQL di bagian [Simpan session dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda).

Mulai dari verifikasi email, aplikasi membaca pengaturan dan secret dari variabel lingkungan. Simpan semuanya di berkas `.env` selama pengembangan, lalu jalankan aplikasi dengan berkas tersebut:

```bash
$ npm run start:dev -- --env-file .env
```

#### Daftarkan module autentikasi

Package ini tidak pernah membaca tabel pengguna Anda. Ia meminta kode Anda untuk mengambil pengguna berdasarkan id, dan kode Anda yang menentukan seperti apa bentuk pengguna tersebut. Berikut adalah pengguna pada toko ini. `emailVerified` mencatat apakah pelanggan telah membuktikan kepemilikan alamat tersebut; verifikasi email mengaturnya, dan pemesanan, sign-in Google, serta magic link bergantung padanya:

```typescript
@@filename(src/users/user)
export type Role = 'customer' | 'staff' | 'admin';

export interface User {
  id: string;
  email: string;
  /** Whether the owner proved the address to us, e.g. by using a magic link. */
  emailVerified: boolean;
  roles: Role[];
}
```

Repository menyimpan hash kata sandi untuk dirinya sendiri. Semua yang dikembalikannya adalah `User` tanpa hash tersebut, sehingga pengguna dapat dikembalikan dari sebuah route atau ditulis ke log tanpa membocorkan hash:

```typescript
@@filename(src/users/users.repository)
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { User } from './user.js';

interface UserRow extends User {
  passwordHash: string | null;
}

/**
 * In-memory stand-in for your data layer (Prisma, Drizzle, TypeORM, ...).
 * Only `User` objects leave this class: password hashes stay inside.
 */
@Injectable()
export class UsersRepository {
  private readonly rows = new Map<string, UserRow>();

  async create(
    email: string,
    { passwordHash = null, emailVerified = false }: { passwordHash?: string | null; emailVerified?: boolean } = {},
  ): Promise<User> {
    const row: UserRow = { id: randomUUID(), email: normalize(email), emailVerified, roles: ['customer'], passwordHash };
    this.rows.set(row.id, row);
    return toUser(row);
  }

  async findById(id: string): Promise<User | null> {
    const row = this.rows.get(id);
    return row ? toUser(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = this.findRow(email);
    return row ? toUser(row) : null;
  }

  /** For password sign-in only. */
  async findCredentials(email: string): Promise<{ user: User; passwordHash: string | null } | null> {
    const row = this.findRow(email);
    return row ? { user: toUser(row), passwordHash: row.passwordHash } : null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) {
      row.passwordHash = passwordHash;
    }
  }

  async updateEmail(id: string, email: string): Promise<User | null> {
    const row = this.rows.get(id);
    if (!row) {
      return null;
    }
    row.email = normalize(email);
    row.emailVerified = false; // nobody has proven the new address yet
    return toUser(row);
  }

  private findRow(email: string) {
    const normalized = normalize(email);
    return [...this.rows.values()].find((row) => row.email === normalized);
  }
}

// As the package passes addresses to handlers: an accent typed as two code points matches the stored one.
const normalize = (email: string) => email.trim().normalize('NFC').toLowerCase();
const toUser = ({ id, email, emailVerified, roles }: UserRow): User => ({ id, email, emailVerified, roles: [...roles] });
```

```typescript
@@filename(src/users/users.module)
import { Module } from '@nestjs/common';
import { UsersRepository } from './users.repository.js';

@Module({
  providers: [UsersRepository],
  exports: [UsersRepository],
})
export class UsersModule {}
```

Berikutnya adalah **credential provider**. Sebuah provider memeriksa request yang masuk dan mengembalikan pengguna yang dibuktikan oleh request tersebut, atau `null` jika request tidak membawa kredensial yang dipahaminya. `SessionCookieProvider` membaca cookie session, memuat session, dan meneruskannya ke method `validate()` Anda, yang kemudian memuat pengguna:

```typescript
@@filename(src/auth/session-auth.provider)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, SessionCookieProvider, type SessionRecord } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class SessionAuth extends SessionCookieProvider<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    // Adds this provider to the chain the guard runs for every request.
    registry.registerProvider(this);
  }

  // Called for every request with a live session cookie.
  // Returning null (the user was deleted) ends the session.
  validate(session: SessionRecord) {
    return this.usersRepository.findById(session.userId);
  }
}
```

Provider adalah class `@Injectable()` biasa, sehingga dapat meng-inject apa pun yang dibutuhkannya, dan mendaftarkan dirinya sendiri: constructor-nya menyerahkan `this` ke `AuthenticationRegistry`, yaitu daftar provider milik package yang dikonsultasikan oleh guard. Class dasar menerima `SessionService` melalui property injection, itulah sebabnya constructor hanya mencantumkan `UsersRepository` dan registry. Karena `validate()` berjalan pada setiap request yang terautentikasi, pengguna yang dihapus langsung kehilangan akses seketika, bukan saat session kedaluwarsa. Jika data pengguna berada di database yang sama dengan session, store dapat membaca pengguna dalam query yang sama dan meneruskannya ke `validate()` sebagai `session.extra`, sehingga satu request hanya membutuhkan satu pembacaan alih-alih dua; [Simpan session dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda) menunjukkan caranya.

Sediakan provider tersebut dalam module Anda sendiri. `AuthModule` akan menampung semua yang ditambahkan tutorial ini di bawah `src/auth`:

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { SessionAuth } from './session-auth.provider.js';

@Module({
  imports: [UsersModule],
  providers: [SessionAuth],
})
export class AuthModule {}
```

Sekarang daftarkan `AuthenticationModule` di root module, di sebelah `AuthModule`:

```typescript
@@filename(src/app.module)
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AuthenticationModule.forRoot({
      session: {
        absoluteTtl: '14d', // signed out after 14 days, however active
        idleTtl: '3d', // or after 3 days without a request
      },
    }),
    UsersModule,
    AuthModule,
  ],
})
export class AppModule {}
```

`forRoot()` hanya menerima nilai: masa berlaku, secret, client id, dan halaman yang ditautkan email Anda. Tidak ada class yang dimasukkan ke dalam opsi. Credential provider, handler yang ditambahkan bagian-bagian berikutnya, dan [database store](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda) merupakan provider dari module Anda sendiri, dan masing-masing mendaftarkan dirinya dari constructor-nya sendiri, sehingga berada tepat di sebelah apa pun yang di-inject-nya, dan opsi module tetap berupa data biasa. Masa berlaku dinyatakan dalam milidetik, atau string seperti `'15m'` dan `'14d'`, hingga 100 tahun. `@nestjs/jwt` menghitung dalam detik, sehingga masa berlaku numerik di bawah satu menit akan mencatat peringatan saat startup: `3600` di sini berarti 3,6 detik, bukan satu jam.

Saat startup, setelah constructor setiap provider selesai dijalankan, registry akan terkunci dan mencatat rantai yang akan dicobanya:

```bash
LOG [AuthenticationModule] AuthenticationRegistry: providers SessionAuth
```

Module ini juga mendaftarkan sebuah global guard. Mulai sekarang, **setiap route mewajibkan pengguna yang sudah masuk** dan menjawab `401 Unauthorized` kepada siapa pun selain itu. Jika aplikasi Anda sudah memiliki route yang harus tetap terbuka, seperti pemeriksaan kesehatan atau katalog produk, tandai dengan `@Public()`, yang diperkenalkan pada bagian berikutnya.

> info **Petunjuk** Session disimpan di dalam memori hingga sebuah provider mendaftarkan store, dan saat `NODE_ENV` disetel ke `production`, module akan menolak untuk berjalan dengan cara tersebut. Bagian [selanjutnya](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda) memindahkannya ke database Anda.

#### Tambahkan pendaftaran dan masuk

Validasi body request terlebih dahulu. Pendaftaran menerapkan panjang kata sandi minimum; proses masuk tidak, sehingga kata sandi yang ditetapkan berdasarkan aturan lama tetap berfungsi:

```typescript
@@filename(src/auth/auth.dto)
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class SignUpDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;
}

export class SignInDto {
  @IsEmail()
  email: string;

  @IsString()
  password: string;
}
```

Aturan yang sama sebagai schema Zod, dengan tipe hasil inferensinya menggantikan class tersebut. Nest 12.1 memvalidasi objek [Standard Schema](https://standardschema.dev/) apa pun, dari Zod, Valibot, atau ArkType, melalui `StandardSchemaValidationPipe`:

```typescript
@@filename(src/auth/auth.schemas)
import { z } from 'zod';

export const signUpSchema = z.object({
  email: z.email(),
  password: z.string().min(12).max(128),
});
export type SignUpDto = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: z.email(),
  password: z.string(),
});
export type SignInDto = z.infer<typeof signInSchema>;
```

`PasswordHasher` melakukan hash kata sandi dengan scrypt (`crypto.scrypt`, pada threadpool libuv, sehingga tidak memblokir event loop), menggunakan parameter yang direkomendasikan OWASP secara default. Sebuah service membungkus dua hal yang dibutuhkan controller:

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
    if (await this.usersRepository.findByEmail(email)) {
      throw new ConflictException('Email already registered');
    }
    // The address is unverified: anyone can type any email into a sign-up form.
    return this.usersRepository.create(email, { passwordHash: await this.passwordHasher.hash(password) });
  }

  /** The user, or `null` when the email or the password is wrong. */
  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.usersRepository.findCredentials(email);
    // With no account (or no password), verify() checks a dummy hash, so the
    // response time does not reveal which emails are registered.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found?.passwordHash) {
      return null;
    }
    // The cost settings changed since this hash was stored: upgrade it now,
    // while we have the plaintext.
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.usersRepository.updatePasswordHash(found.user.id, await this.passwordHasher.hash(password));
    }
    return found.user;
  }
}
```

- `verify()` tanpa hash yang tersimpan memeriksa kata sandi terhadap hash tiruan (dummy hash). Email yang tidak dikenal dan kata sandi yang salah memerlukan waktu yang sama dan menghasilkan jawaban yang sama, sehingga tidak satu pun mengungkapkan email mana yang memiliki akun.
- Kata sandi di-hash dengan scrypt dari `node:crypto`, pada parameter yang direkomendasikan OWASP (N=2^17, r=8, p=1: sekitar 128 MiB memori per hash), pada thread pool libuv. Itu adalah fungsi memory-hard, yang bukan sifat bcrypt, dan tidak memerlukan dependensi native. Setiap hash mencatat parameter pembuatannya (`$scrypt$ln=17,r=8,p=1$...`). Saat Anda menaikkan cost dengan opsi `password`, `needsRehash()` memberi tahu Anda hash tersimpan mana yang perlu ditingkatkan, dan satu-satunya saat Anda dapat melakukannya adalah ketika pengguna masuk. Sampai saat itu, `verify()` melengkapi pemeriksaan hash lama yang lebih ringan agar setara dengan beban kerja parameter baru, sehingga tetap memakan waktu selama email yang tidak dikenal. Menurunkan cost tidak dapat disembunyikan dengan cara itu: hash yang dibuat dengan parameter yang lebih berat memerlukan waktu lebih lama untuk diperiksa hingga ditingkatkan. Cost tersebut memiliki batas maksimum 1 GiB memori dan 16 kali beban kerja default per hash, sehingga dengan `r` pada 8, `logN` berhenti pada 20. Parameter yang melampauinya akan gagal saat startup, dan hash tersimpan yang dibuat dengannya tidak akan pernah lolos verifikasi.
- `register()` membiarkan alamat tersebut belum terverifikasi. Mengetik email ke dalam formulir pendaftaran tidak membuktikan bahwa Anda memilikinya.

Controller mengubah kata sandi yang terverifikasi menjadi sesi:

```typescript
@@filename(src/auth/auth.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public, SignInService } from '@nestjs/authentication';
import { SignInDto, SignUpDto } from './auth.dto.js';
import { CredentialsService } from './credentials.service.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly signInService: SignInService,
  ) {}

  @Post('sign-up')
  async signUp(@Body() body: SignUpDto) {
    const user = await this.credentialsService.register(body.email, body.password);
    await this.signInService.signIn(user.id, { method: 'password' });
    return user;
  }

  @Post('sign-in')
  @HttpCode(200)
  async signIn(@Body() body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const { session } = await this.signInService.signIn(user.id, { method: 'password' });
    return { mfaRequired: session.mfa === 'pending' };
  }
}
```

`@Public()` pada class melewati autentikasi untuk kedua route. `SignInService.signIn()` adalah satu-satunya tempat faktor pertama berubah menjadi sesi: langkah ini memanggilnya setelah kata sandi, dan langkah Google serta magic link juga melaluinya. Ini membuat sesi dan menetapkan cookie sesi langsung pada response itu sendiri, baik pada Express maupun Fastify, sehingga controller tidak memerlukan `@Req()` maupun `@Res()`:

- Cookie tersebut, `__Host-sid`, menyimpan token acak 256-bit dan bersifat `HttpOnly`, `Secure`, serta `SameSite=Lax`. Awalan `__Host-` memberi tahu browser untuk menerimanya hanya dari host ini, sehingga halaman di subdomain lain tidak dapat menanamkan cookie sesi miliknya sendiri. Hanya hash SHA-256 dari token yang disimpan, sehingga penyimpanan sesi yang bocor tidak dapat diputar ulang sebagai cookie.
- Ini menghapus sesi yang dimiliki browser ini sebelumnya, yang melindungi dari session fixation.
- Ini menolak, dengan status 403, permintaan masuk yang dikirim dari halaman situs web lain. Jika tidak, halaman tersebut dapat memasukkan browser pelanggan ke akun pilihan penyerang (login CSRF).
- `method` dicatat dalam jejak audit, yang disebutkan pada bagian [mengelola sesi](/security/authentication#izinkan-pelanggan-mengelola-sesi-mereka).
- `mfaRequired` tetap `false` hingga Anda [menambahkan faktor kedua](/security/authentication#tambahkan-autentikasi-dua-faktor).

Dengan schema Zod, parameter body mendeklarasikan schema-nya alih-alih sebuah class:

```typescript
@@filename(src/auth/auth.controller)
import { signInSchema, signUpSchema, type SignInDto, type SignUpDto } from './auth.schemas.js';
// ...
@Post('sign-up')
async signUp(@Body({ schema: signUpSchema }) body: SignUpDto) {
  // ...
}

@Post('sign-in')
@HttpCode(200)
async signIn(@Body({ schema: signInSchema }) body: SignInDto) {
  // ...
}
```

Daftarkan controller tersebut di `AuthModule`:

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { SessionAuth } from './session-auth.provider.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [SessionAuth, CredentialsService],
})
export class AuthModule {}
```

> info **Petunjuk** DTO hanya diterapkan oleh validation pipe: ikat `ValidationPipe` secara global, sebagai provider `APP_PIPE` pada `AppModule` atau dengan `useGlobalPipes()` di `main.ts`. Dengan schema Zod, ikat `StandardSchemaValidationPipe` dengan cara yang sama sebagai gantinya: sebuah aplikasi menggunakan salah satunya. Halaman [validasi](/application/validation) memuat opsi untuk masing-masing.

> info **Petunjuk** Chrome, Firefox, dan curl memperlakukan `http://localhost` sebagai origin yang aman serta menerima cookie `Secure` dan `__Host-` darinya, sehingga Anda tidak memerlukan HTTPS selama pengembangan. Pada host lain melalui HTTP biasa, seperti alamat LAN, atur `cookie.secure` ke `false` pada opsi `session` di sana; cookie tersebut kemudian diberi nama `sid`.

Cookie sesi juga dilindungi dari cross-site request forgery. Selain `SameSite=Lax`, module ini mengabaikan cookie pada request `POST`, `PUT`, `PATCH`, dan `DELETE`, serta pada handshake WebSocket, yang berasal dari origin lain, dinilai berdasarkan header `Sec-Fetch-Site`, `Origin`, dan `Host`, sehingga request tersebut bersifat anonim. Klien yang tidak mengirimkan `Sec-Fetch-Site` maupun `Origin`, seperti curl dan aplikasi seluler Anda, tidak terpengaruh. Jika aplikasi web Anda berjalan pada origin yang berbeda dari API, cantumkan di `session.trustedOrigins`.

Pada Nest 12.1 atau yang lebih baru, panggil juga `app.enableCsrfProtection()` di `main.ts`. Ini membuat keputusan yang sama untuk setiap route, dengan status 403, termasuk route publik yang belum memiliki sesi untuk dilindungi. Teruskan `trustedOrigins` yang sama seperti pada opsi `session`.

#### Verifikasi alamat email

Siapa pun dapat mengetik alamat apa pun ke dalam formulir pendaftaran. Hingga pelanggan membuktikan bahwa alamat tersebut miliknya, dengan membuka tautan yang dikirimkan ke sana, toko memperlakukannya sebagai belum terverifikasi: toko tidak akan menerima pesanan yang struknya akan dikirim ke sana, dan tidak akan mengizinkan akun Google atau magic link masuk ke akun tersebut, seperti yang ditunjukkan pada bagian selanjutnya. Package ini membuat dan memeriksa tautan tersebut. Aplikasi Anda mengirimkannya, dengan library email pilihan Anda; toko ini menggunakan `@nestjs/mail`:

```bash
$ npm i --save @nestjs/mail
```

Mulai langkah ini, aplikasi membaca pengaturan dari variabel lingkungan. Tambahkan URL publik aplikasi ke `.env`. Tautan di dalam email mengarah ke halaman-halaman aplikasi web di sana:

```bash
APP_URL=http://localhost:3000
```

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Dalam sebuah aplikasi, muat variabel lingkungan melalui [`@nestjs/config`](/application/configuration) dengan schema validasi, sehingga variabel yang hilang atau tidak valid menghentikan aplikasi saat startup alih-alih pada request pertama, lalu baca nilainya dari `ConfigService`.

Daftarkan `MailModule` di `AppModule`. Kedua module sekarang membaca variabel lingkungan, sehingga `AuthenticationModule` beralih ke `forRootAsync()`: factory-nya dijalankan saat bootstrap, sedangkan argumen `forRoot()` dievaluasi saat berkas diimpor, yang tidak masalah selama setiap nilai berupa literal. Dengan `@nestjs/config`, tambahkan `inject: [ConfigService]` dan baca nilainya dari service yang diinjeksi sebagai gantinya. Dalam pengembangan, `LogMailTransport` mencetak setiap email ke log aplikasi, sehingga Anda dapat mengikuti tautannya; atur `SMTP_URL` untuk mengirim email sungguhan. `FileTemplateEngine` merender body email dari berkas HTML di `src/mail/templates`, satu berkas per email:

```typescript
@@filename(src/app.module)
import { FileTemplateEngine, LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
// ...
import { join } from 'node:path';
// ...

@Module({
  imports: [
    MailModule.forRootAsync({
      useFactory: () => ({
        // Your provider in production. In development, each email (links
        // included) is printed to the log.
        transport: process.env.SMTP_URL ? new SmtpTransport({ url: process.env.SMTP_URL }) : new LogMailTransport(),
        // The emails' HTML: the templates in mail/templates, next to this file
        templates: new FileTemplateEngine({ dir: join(import.meta.dirname, 'mail/templates') }),
        from: 'Accounts <accounts@example.com>',
      }),
    }),
    AuthenticationModule.forRootAsync({
      // ...
```

Kompiler TypeScript tidak menyalin berkas HTML ke `dist`: tambahkan template tersebut ke assets di `nest-cli.json`, seperti yang ditunjukkan pada tutorial [Mail](/application/mail#register-the-mail-module); tutorial tersebut juga membahas sintaks template.

Email verifikasi berupa sebuah template. Tautan diletakkan di antara kurung kurawal ganda, yang melakukan escape terhadapnya:

```html
@@filename(src/mail/templates/verify-email.html)
<p>Confirm the email address of your store account:</p>
<p><a href="{{ '{' }}{{ '{' }} url {{ '}' }}{{ '}' }}">Confirm my address</a></p>
<p>If you didn't create an account, ignore this email.</p>
```

Sebuah class email merender email dari template, dengan tautan sebagai konteksnya, dan sebuah `EmailVerificationHandler` menghubungkan package ke dalamnya: `send()` mengirimkan tautan, dan `markVerified()` mencatat alamat yang terverifikasi di tabel pengguna Anda. Seperti provider kredensial, sebuah handler mendaftarkan dirinya sendiri, di bawah nama fitur yang dilayaninya:

```typescript
@@filename(src/auth/email-verification.mailer)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, EmailVerificationHandler, type EmailVerificationLink } from '@nestjs/authentication';
import { Mailer, type Mailable } from '@nestjs/mail';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class VerifyEmailMail implements Mailable<EmailVerificationLink> {
  render({ url }: EmailVerificationLink) {
    return {
      subject: 'Confirm your email address',
      template: 'verify-email',
      context: { url },
    };
  }
}

@Injectable()
export class EmailVerificationMailer extends EmailVerificationHandler {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send(link: EmailVerificationLink) {
    await this.mailer.send(VerifyEmailMail, { to: link.email, data: link });
  }

  // Runs when the link is used. It verifies nothing if the address changed since.
  markVerified(userId: string, email: string) {
    return this.usersRepository.markEmailVerified(userId, email);
  }
}
```

`markVerified()` hanya menandai alamat tempat tautan dikirim. Jika pelanggan telah mengubah alamatnya sejak saat itu, tautan tersebut tidak memverifikasi apa pun. Repository memperbarui baris hanya selama alamatnya cocok, yang dalam SQL berupa satu pembaruan bersyarat (`UPDATE users SET email_verified = true WHERE id = $1 AND email = $2`):

```typescript
@@filename(src/users/users.repository)
/** Only if `email` is still the user's address: a link sent to an old one verifies nothing. */
async markEmailVerified(id: string, email: string): Promise<boolean> {
  const row = this.rows.get(id);
  if (!row || row.email !== normalize(email)) {
    return false;
  }
  row.emailVerified = true;
  return true;
}
```

Sebuah fitur memiliki dua bagian: handler-nya, dan opsinya. Sediakan handler di `AuthModule`, dan konfigurasikan halaman yang dibuka oleh tautan. Satu bagian tanpa bagian lainnya akan gagal saat startup, dengan pesan yang menyebutkan bagian yang hilang:

```typescript
@@filename(src/auth/auth.module)
providers: [
  SessionAuth,
  CredentialsService,
  EmailVerificationMailer,
],
```

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    session: {
      // ...
    },
    emailVerification: { url: `${process.env.APP_URL}/verify-email` },
  }),
}),
```

Kirim tautan saat pelanggan mendaftar:

```typescript
@@filename(src/auth/auth.controller)
import { EmailVerificationService, Public, SignInService } from '@nestjs/authentication';
// ...
constructor(
  private readonly credentialsService: CredentialsService,
  private readonly signInService: SignInService,
  private readonly emailVerificationService: EmailVerificationService,
) {}

@Post('sign-up')
async signUp(@Body() body: SignUpDto) {
  const user = await this.credentialsService.register(body.email, body.password);
  await this.signInService.signIn(user.id, { method: 'password' });
  // The link in this email proves the customer owns the address.
  await this.emailVerificationService.send(user);
  return user;
}
```

Kemudian tambahkan endpoint-nya. Tautan membuka halaman aplikasi web, yang mengirimkan token dari URL-nya kembali ke API menggunakan POST: pemindai email dan pratinjau tautan mengikuti tautan dalam email dengan request GET, dan akan menghabiskannya sebelum pelanggan mengklik.

```typescript
@@filename(src/auth/email-verification.controller)
import { BadRequestException, Body, ConflictException, Controller, HttpCode, Post } from '@nestjs/common';
import { CurrentUser, EmailVerificationService, Public } from '@nestjs/authentication';
import type { User } from '../users/user.js';

@Controller('auth/email')
export class EmailVerificationController {
  constructor(private readonly emailVerificationService: EmailVerificationService) {}

  // Called by the page the link opens, which POSTs the token from its URL.
  @Public()
  @Post('verify')
  @HttpCode(200)
  async verify(@Body('token') token: string) {
    const verified = await this.emailVerificationService.verify(token);
    if (!verified) {
      throw new BadRequestException('Invalid or expired link');
    }
    return { email: verified.email, emailVerified: true };
  }

  // "Send the link again", to the signed-in customer's current address.
  @Post('verification')
  @HttpCode(202)
  async resend(@CurrentUser() user: User) {
    if (user.emailVerified) {
      throw new ConflictException('Email address already verified');
    }
    await this.emailVerificationService.send(user);
  }
}
```

- `EmailVerificationService.send()` menyimpan hash SHA-256 dari token acak 256-bit, beserta id pelanggan dan alamatnya, lalu meneruskan tautan ke handler Anda. Token itu sendiri hanya ada di dalam email.
- Tautan hanya berfungsi sekali, selama 24 jam (`emailVerification.ttl`), dan hanya untuk alamat tempat tautan tersebut dikirim. `verify()` mengembalikan `null` untuk token yang tidak dikenal, sudah digunakan, atau kedaluwarsa, serta untuk alamat yang telah berubah sejak saat itu, dan route menjawab dengan status 400.
- `resend` bukan `@Public()`: hanya pelanggan yang sudah masuk yang dapat meminta tautan baru, dan hanya ke alamatnya sendiri, sehingga route tidak mengungkapkan apa pun tentang akun lain.

Daftarkan controller:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  AuthController,
  EmailVerificationController,
],
```

Package ini juga dapat mewajibkan alamat yang terverifikasi pada sebuah route: `@Authenticate()` dengan `verifiedEmail: true` menjawab pelanggan yang sudah masuk tetapi alamatnya belum terverifikasi dengan status 403. [Membaca pengguna saat ini](/security/authentication#membaca-pengguna-saat-ini) menggunakannya untuk melakukan pemesanan.

> info **Petunjuk** `LogMailTransport` mencatat teks setiap email pada level `debug`, termasuk tautan, sehingga jangan pernah menggunakannya di lingkungan tempat log dikirim ke layanan eksternal. Di lingkungan produksi, atur `SMTP_URL`, atau teruskan transport lain, seperti `ResendTransport`. Tutorial [Mail](/application/mail) membahas opsi-opsi tersebut.

#### Atur ulang kata sandi yang terlupa

Pelanggan yang lupa kata sandinya akan meminta tautan, lalu memilih kata sandi baru pada halaman yang dibuka tautan tersebut. Email yang mengirimkan tautan tersebut adalah template lain:

```html
@@filename(src/mail/templates/password-reset.html)
<p>Someone asked to reset the password of your store account.</p>
<p><a href="{{ '{' }}{{ '{' }} url {{ '}' }}{{ '}' }}">Choose a new password</a></p>
<p>The link works once, for an hour. If it wasn't you, ignore this email: your password stays as it is.</p>
```

Package ini mengelola token; `PasswordResetHandler` mencari akun, mengirim email, dan menyimpan hash kata sandi baru:

```typescript
@@filename(src/auth/password-reset.mailer)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, PasswordResetHandler, type PasswordResetLink } from '@nestjs/authentication';
import { Mailer, type Mailable } from '@nestjs/mail';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class PasswordResetMail implements Mailable<PasswordResetLink> {
  render({ url }: PasswordResetLink) {
    return {
      subject: 'Reset your password',
      template: 'password-reset',
      context: { url },
    };
  }
}

@Injectable()
export class PasswordResetMailer extends PasswordResetHandler {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  // The link goes to the address the account has stored, and works only while
  // the account keeps that address and this hash: any change invalidates it.
  async findUser(email: string) {
    const found = await this.usersRepository.findCredentials(email);
    return found && { id: found.user.id, email: found.user.email, passwordHash: found.passwordHash };
  }

  async send(link: PasswordResetLink) {
    await this.mailer.send(PasswordResetMail, { to: link.email, data: link });
  }

  updatePassword(userId: string, passwordHash: string) {
    return this.usersRepository.updatePasswordHash(userId, passwordHash);
  }
}
```

`findUser()` mengembalikan id akun, alamat yang tersimpan, serta hash kata sandi yang tersimpan, atau `null` untuk akun tanpa kata sandi. Tautan dikirim ke alamat yang tersimpan tersebut, bukan ke alamat yang diketikkan ke dalam formulir: pencarian yang mengabaikan aksen atau titik, seperti pada collation bawaan MySQL, akan mengirimkan tautan milik seorang pelanggan kepada siapa pun yang mengetikkan alamat yang mirip. Tautan hanya berlaku selama alamat dan hash belum berubah, sehingga perubahan kata sandi melalui route mana pun akan membatalkan tautan yang dikirim sebelumnya. Mengosongkan alamat atau hash merupakan sebuah error, yang akan dicatat oleh package alih-alih mengirim tautan.

Jika aplikasi Anda melakukan hashing kata sandi dengan sesuatu selain `PasswordHasher`, seperti argon2 atau bcrypt, berikan method `hashPassword()` pada handler tersebut. `reset()` kemudian akan menyimpan hash yang dikembalikannya alih-alih hash scrypt, sehingga kata sandi baru berada dalam format yang diperiksa oleh proses masuk Anda:

```typescript
@@filename(src/auth/password-reset.mailer)
import * as argon2 from 'argon2';
// ...
hashPassword(password: string) {
  return argon2.hash(password);
}
```

Method ini menerima kata sandi persis seperti yang diketikkan pelanggan, setelah `reset()` menerimanya: tidak kosong dan paling banyak 4 KiB. Batas yang lebih ketat dari hasher Anda, seperti batas 72 byte pada bcrypt, harus Anda periksa sendiri sebelum memanggil `reset()`. Ketika `hashPassword()` melempar error, kata sandi dan sesi masuk tetap seperti semula, dan tautan tersebut dapat digunakan kembali.

Aktifkan pengaturan ulang kata sandi di samping verifikasi email, handler di `AuthModule` dan halaman di opsi:

```typescript
@@filename(src/auth/auth.module)
providers: [
  SessionAuth,
  CredentialsService,
  EmailVerificationMailer,
  PasswordResetMailer,
],
```

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    emailVerification: { url: `${process.env.APP_URL}/verify-email` },
    passwordReset: { url: `${process.env.APP_URL}/reset-password` },
  }),
}),
```

Satu endpoint menerima alamat email, dan endpoint lainnya menerima token serta kata sandi baru yang mengikuti aturan pendaftaran:

```typescript
@@filename(src/auth/auth.dto)
// ...

export class EmailDto {
  @IsEmail()
  email: string;
}

/** The token from the reset link, and the new password, under the sign-up rules. */
export class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
export const emailSchema = z.object({
  email: z.email(),
});
export type EmailDto = z.infer<typeof emailSchema>;

/** The token from the reset link, and the new password, under the sign-up rules. */
export const resetPasswordSchema = z.object({
  token: z.string(),
  password: z.string().min(12).max(128),
});
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
```

```typescript
@@filename(src/auth/password-reset.controller)
import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import { PasswordResetService, Public } from '@nestjs/authentication';
import { EmailDto, ResetPasswordDto } from './auth.dto.js';

@Public()
@Controller('auth/password')
export class PasswordResetController {
  constructor(private readonly passwordResetService: PasswordResetService) {}

  // The same answer, as fast, whether or not the address has an account:
  // request() returns before it looks the address up.
  @Post('forgot')
  @HttpCode(202)
  forgot(@Body() body: EmailDto) {
    this.passwordResetService.request(body.email);
  }

  // Called by the page the link opens, with the token from its URL and the new password.
  @Post('reset')
  @HttpCode(200)
  async reset(@Body() body: ResetPasswordDto) {
    const result = await this.passwordResetService.reset(body.token, body.password, { signIn: true });
    if (!result) {
      throw new BadRequestException('Invalid or expired link');
    }
    return { mfaRequired: result.signedIn?.session.mfa === 'pending' };
  }
}
```

- `request()` langsung mengembalikan response sebelum mencari alamat tersebut. Pencarian akun, penyimpanan token, dan pengiriman email terjadi setelah response dikirim, sehingga request untuk alamat yang tidak terdaftar mendapatkan status 202 yang sama, dalam waktu yang sama, seperti milik pelanggan: route ini tidak dapat memberi tahu siapa pun apakah suatu alamat memiliki akun. Itulah sebabnya `forgot` tidak melakukan `await` pada apa pun. Kegagalan setelah response, seperti server email yang sedang tidak aktif, akan dicatat ke log.
- Tautan hanya berlaku satu kali, selama satu jam (`passwordReset.ttl`), dan hanya selama akun masih memiliki alamat dan kata sandi yang sama seperti saat tautan dikirim.
- `reset()` menyimpan hash kata sandi baru, membatalkan tautan pengaturan ulang lain milik pelanggan tersebut, serta mengakhiri setiap sesi akun tersebut, dan setiap refresh token setelah aplikasi [menerbitkannya](/security/authentication#menerbitkan-token-ke-aplikasi-mobile), sehingga siapa pun yang mengetahui kata sandi lama akan dikeluarkan dari mana saja. [API key](/security/authentication#terbitkan-api-key-untuk-mitra) disimpan di tabel Anda sendiri dan tetap valid: untuk mencabutnya juga, cabut pada event `password-reset`. Kata sandi yang kosong atau lebih dari 4 KiB akan menghasilkan `null` tanpa menghabiskan tautan, sehingga pelanggan dapat mencoba lagi. Dengan `signIn: true`, proses ini kemudian memasukkan pelanggan pada browser ini melalui `SignInService`, sehingga pelanggan dengan [autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor) tetap harus memasukkan kode.
- Tautan tersebut juga membuktikan kepemilikan alamat, sehingga `reset()` menandainya sebagai terverifikasi melalui `markVerified()` Anda. Hal itu juga menyelamatkan akun yang didaftarkan oleh orang lain menggunakan alamat pelanggan: pengaturan ulang akan mengganti kata sandi orang asing tersebut dan mengeluarkannya.
- Untuk pelanggan yang membaca email di perangkat lain, atau klien tanpa halaman khusus untuk tautan tersebut, email juga dapat membawa kode pendek: lihat [Tambahkan kode ke email pengaturan ulang kata sandi](/security/authentication#tambahkan-kode-ke-email-reset-kata-sandi).

Dengan schema Zod:

```typescript
@@filename(src/auth/password-reset.controller)
import { emailSchema, resetPasswordSchema, type EmailDto, type ResetPasswordDto } from './auth.schemas.js';
// ...
@Post('forgot')
@HttpCode(202)
forgot(@Body({ schema: emailSchema }) body: EmailDto) {
  this.passwordResetService.request(body.email);
}

@Post('reset')
@HttpCode(200)
async reset(@Body({ schema: resetPasswordSchema }) body: ResetPasswordDto) {
  // ...
}
```

Daftarkan controller:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  AuthController,
  EmailVerificationController,
  PasswordResetController,
],
```

#### Membaca pengguna saat ini

`@CurrentUser()` menyuntikkan pengguna yang dimuat oleh `validate()`:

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

`@CurrentUser('id')` menyuntikkan satu property. `@CurrentSession()` menyuntikkan apa yang dianggap provider sebagai sesi: di sini, catatan sesi yang tersimpan.

> info **Petunjuk** Opsional: beri tahu package tipe pengguna Anda sekali, dan tipe-tipenya akan menyesuaikan. Lakukan augment pada interface `AuthenticationTypes` milik `@nestjs/authentication` di dalam blok `declare module`, dengan `user: User` (tutorial menyimpannya di `src/auth/auth-types.ts`). Sejak saat itu `@CurrentUser('key')` hanya menerima kunci dari `User` dan bertipe sesuai property tersebut, serta `AuthenticationContext.user` dan `.session` juga ikut bertipe. Kunci `sessionExtra` menentukan tipe `SessionRecord.extra`, yaitu data tambahan yang dibaca oleh session store bersama setiap sesi (diekspor sebagai `SessionExtra`, bernilai `unknown` tanpa kunci tersebut). Hal ini tidak menentukan tipe parameter itu sendiri: parameter decorator tidak memiliki kendali atas anotasi tipe, sehingga `user: User` tetap harus ditulis pada parameter. Dan hanya ada satu tipe pengguna untuk seluruh aplikasi, sehingga aplikasi dengan dua jenis principal tetap menggunakan anotasi tersebut. Interface yang sama menerima `refreshTokens: false` untuk aplikasi yang [menonaktifkan refresh token](/security/authentication#menerbitkan-token-ke-aplikasi-mobile).

```typescript
@@filename(src/users/users.module)
@Module({
  controllers: [MeController],
  providers: [UsersRepository],
  exports: [UsersRepository],
})
export class UsersModule {}
```

Controller bukan satu-satunya kode yang membutuhkan data pengguna. Pesanan dimiliki oleh pelanggan yang membuatnya, dan `OrdersService` membaca pelanggan tersebut dari `AuthenticationContext`, sehingga controller tidak perlu meneruskan data pengguna ke bawah:

```typescript
@@filename(src/orders/order)
export interface OrderItem {
  productId: string;
  quantity: number;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  /** In cents. */
  total: number;
  status: 'pending' | 'paid' | 'shipped' | 'refunded';
}
```

```typescript
@@filename(src/orders/orders.service)
import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthenticationContext } from '@nestjs/authentication';
import type { Order, OrderItem } from './order.js';

// Stand-in for the products table: product id → price in cents.
const PRICES = new Map([
  ['salmon-kibble-2kg', 2499],
  ['clumping-litter-10l', 1599],
]);

@Injectable()
export class OrdersService {
  private readonly orders: Order[] = [];

  constructor(private readonly authenticationContext: AuthenticationContext) {}

  findMine(): Order[] {
    const { id } = this.authenticationContext.requireUser();
    return this.orders.filter((order) => order.userId === id);
  }

  place(items: OrderItem[]): Order {
    const { id: userId } = this.authenticationContext.requireUser();
    const total = items.reduce((sum, item) => sum + this.price(item.productId) * item.quantity, 0);
    const order: Order = { id: randomUUID(), userId, items, total, status: 'pending' };
    this.orders.push(order);
    return order;
  }

  private price(productId: string): number {
    const price = PRICES.get(productId);
    if (price === undefined) {
      throw new BadRequestException(`Unknown product ${productId}`);
    }
    return price;
  }
}
```

```typescript
@@filename(src/orders/orders.controller)
import { Body, Controller, Get, Post } from '@nestjs/common';
import { Authenticate } from '@nestjs/authentication';
import type { OrderItem } from './order.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findMine() {
    return this.ordersService.findMine();
  }

  // Receipts and shipping updates go to the customer's email address,
  // so it must be one they proved.
  @Authenticate({ verifiedEmail: true })
  @Post()
  place(@Body('items') items: OrderItem[]) {
    return this.ordersService.place(items);
  }
}
```

`@Authenticate()` dengan `verifiedEmail: true` hanya mengizinkan pelanggan dengan alamat terverifikasi untuk membuat pesanan. Pengguna lain yang sudah masuk akan mendapatkan 403 dengan `error` bernilai `email_unverified`, yang memberi tahu aplikasi web untuk meminta pelanggan membuka [tautan verifikasi](/security/authentication#verifikasi-alamat-email), atau mengirimnya kembali. Statusnya adalah 403, bukan 401: masuk kembali tidak akan membantu. `GET /orders` tidak memiliki persyaratan tersebut. Secara bawaan guard membaca `emailVerified` dari pengguna yang dimuat oleh `validate()`; `EmailVerificationHandler` Anda dapat meng-override `isVerified(user)` jika tipe pengguna Anda menyimpannya dengan cara berbeda.

```typescript
@@filename(src/orders/orders.module)
import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
```

Tambahkan `OrdersModule` ke `imports` dari `AppModule`:

```typescript
@@filename(src/app.module)
UsersModule,
AuthModule,
OrdersModule,
```

`AuthenticationContext` adalah sebuah singleton. Ia membaca pengguna dari request saat ini melalui `AsyncLocalStorage` yang dibuka oleh module di sekitar setiap handler, sehingga nilainya tetap benar pada apa pun yang dipanggil atau di-await oleh handler, tidak peduli berapa banyak request yang berjalan bersamaan. `requireUser()` mengembalikan pengguna, atau melempar `AuthenticationError`, yang dijawab module dengan 401 pada transport mana pun. Di luar request, misalnya di consumer antrean atau cron job, `AuthenticationContext` bernilai kosong, dan method `run()` miliknya menjalankan suatu fungsi sebagai pengguna tertentu. Ia juga kosong di dalam middleware, guard, dan exception filter, yang berjalan di luar handler.

#### Menerbitkan token ke aplikasi mobile

Aplikasi mobile toko melakukan autentikasi menggunakan bearer token alih-alih cookie. Aplikasi ini mengirimkan access token JWT berumur pendek di header `Authorization`, dan memperbaruinya dengan refresh token berumur panjang.

Tambahkan secret penandatanganan ke `.env`. Panjangnya minimal 32 byte. Tanpa secret ini, aplikasi akan menolak untuk berjalan dan menyebutkan opsinya: `accessToken.key` wajib diisi.

```bash
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Aplikasi menerbitkan sekaligus memverifikasi access token, jadi deskripsikan sekali saja melalui opsi `accessToken`. Kunci digunakan untuk menandatanganinya, sementara issuer, audience, dan masa berlaku dimasukkan ke setiap token dan diperiksa pada setiap request:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    session: {
      // ...
    },
    accessToken: {
      key: process.env.JWT_SECRET!,
      issuer: 'https://api.example.com',
      audience: 'mobile-app',
      ttl: '15m',
    },
  }),
}),
```

Dengan secret sebagai kuncinya, token ditandatangani menggunakan HS256. Provider kredensial kedua bertugas memverifikasinya. `JwtBearerProvider` membaca header `Authorization`, memeriksa tanda tangan terhadap kunci `accessToken`, serta `exp`, `iss`, dan `aud`, lalu meneruskan klaim yang telah diverifikasi ke `validate()` Anda:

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
    super({ realm: 'store' });
    // Second in the chain, after SessionAuth (order 0).
    registry.registerProvider(this, { order: 1 });
  }

  // Called after the signature and claims checked out.
  // Returning null (the user was deleted) rejects the token.
  validate({ sub }: JwtClaims) {
    return sub ? this.usersRepository.findById(sub) : null;
  }
}
```

> info **Petunjuk** HS256 dengan shared secret cocok untuk API yang menerbitkan sekaligus memverifikasi tokennya sendiri. Jika layanan lain juga ikut memverifikasinya, jadikan kunci `accessToken` sebagai kunci privat ES256: `JwtAuth` kemudian memverifikasi menggunakan pasangan publiknya, begitu juga layanan lain. Untuk menerima token dari issuer lain, teruskan URL `jwks` miliknya ke `super()`, yang harus menggunakan https (http biasa hanya di localhost), atau kunci publiknya (`key`), bersama `issuer` dan `audience`: keduanya wajib diisi, karena identity provider menandatangani token setiap klien dengan kunci yang sama. Untuk token tanpa audience, teruskan `audience: false` dan periksa klaim yang menyebutkan klien Anda di `validate()`. Tambahkan `clockTolerance: '30s'` untuk perbedaan jam pada issuer lain, dan `maxAge: '1h'` untuk menolak token yang diterbitkan lebih lama dari waktu tersebut. Sebuah `jwks` menerima `RS256` dan `ES256` secara bawaan: jika issuer Anda menandatangani dengan algoritma lain, cantumkan di `algorithms`, seperti `['PS256']`. Algoritma `HS` ditolak jika menggunakan `jwks`. Untuk berbagi satu kumpulan kunci di antara beberapa provider, teruskan `JwksClient` sebagai `jwks` alih-alih URL; opsi yang diterima meliputi `cacheTtl` (bawaan `'10m'`), `cooldown` (bawaan `'30s'`), dan `timeout` (bawaan `'5s'`). Kunci berupa teks PEM atau `KeyObject`; impor JWK dengan `createPublicKey()` dari `node:crypto`, dengan meneruskan JWK sebagai `key` dan `'jwk'` sebagai `format`. Nilai `key` atau `jwks` yang kosong, seperti environment variable yang belum disetel, akan gagal saat startup alih-alih kembali menggunakan opsi `accessToken`. Layanan yang hanya memverifikasi token dapat mengabaikan `accessToken` sepenuhnya dan memberikan kepada `super()` apa yang digunakannya untuk memverifikasi: shared `key`, atau `jwks` bersama `issuer` dan `audience`.

Daftarkan sebagai provider di `AuthModule`:

```typescript
@@filename(src/auth/auth.module)
providers: [
  SessionAuth,
  JwtAuth,
  CredentialsService,
],
```

Untuk setiap request, guard menanyakan provider dalam urutan `order` menaik, dan yang pertama mengembalikan pengguna akan menang. `SessionAuth` terdaftar dengan urutan default, `0`, dan `JwtAuth` meminta `1`, sehingga request dengan cookie session masuk melalui `SessionAuth`, dan request dengan bearer token, yang tidak memiliki cookie, mendapatkan `null` dari `SessionAuth` dan ditangani oleh `JwtAuth`. Urutan ditentukan saat registrasi alih-alih diserahkan pada urutan konstruksi provider oleh Nest: urutan tersebut mengikuti graf module, dan berubah ketika provider dipindahkan ke module lain atau ketika import ditambahkan. Dua provider yang meminta urutan yang sama akan gagal saat startup dengan menyebutkan keduanya. Request tanpa keduanya mendapatkan 401 dengan `missing_credentials` sebagai `errorCode`-nya; header `WWW-Authenticate`-nya mencantumkan apa yang diterima provider: `Bearer realm="store"`. Token yang gagal diverifikasi mendapatkan 401 yang menjelaskan alasannya, sebagaimana dijelaskan oleh RFC 6750, misalnya `error="invalid_token", error_description="token expired"`. Hal ini memberi tahu aplikasi seluler untuk melakukan refresh.

Sekarang endpoint yang menerbitkan token:

```typescript
@@filename(src/auth/tokens.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { SignInDto } from './auth.dto.js';
import { CredentialsService } from './credentials.service.js';

@Public()
@Controller('auth/token')
export class TokensController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly tokenService: TokenService,
  ) {}

  @Post()
  @HttpCode(200)
  async issue(@Body() body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.tokenService.issue(user.id, {
      method: 'password',
      // `amr` goes into this access token and into every refreshed one.
      claims: { amr: ['pwd'] },
    });
  }

  // An unknown, expired or reused refresh token gets a 401.
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body('refreshToken') refreshToken: string) {
    return this.tokenService.refresh(refreshToken);
  }
}
```

`TokenService.issue()` menandatangani access token dengan opsi `accessToken`, memulai refresh token, dan mengembalikan keduanya bersama `expiresIn`, yaitu masa berlaku access token dalam detik. Refresh token bersifat opaque dan disimpan sebagai hash. Masing-masing hanya berfungsi sekali: `refresh()` menghabiskannya dan mengembalikan penerusnya bersama access token baru. Penerus dari satu kali masuk membentuk satu keluarga. Jika token yang sudah dipakai muncul kembali, dua pihak memegangnya—pencuri dan aplikasi—sehingga service mencabut seluruh keluarga dan keduanya harus masuk kembali. Refresh token yang tidak dikenal, kedaluwarsa, atau digunakan kembali akan melempar `RefreshTokenError`, sebuah `AuthenticationError`, yang dijawab module dengan 401, sehingga `refresh` tidak memerlukan penanganan error tersendiri.

Claim `amr` mencatat cara pengguna masuk, dan [autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor) bergantung padanya. `issue()` menyimpan `claims` bersama keluarga refresh token, dan `refresh()` memasukkannya ke dalam setiap access token yang diterbitkannya, sehingga token yang di-refresh menggambarkan proses masuk yang sama. Jauhkan fakta yang dapat berubah, seperti peran, dari `claims`: nilainya akan tetap berada di dalam token selama keluarga tersebut hidup. Sebagai gantinya, `validate()` memuat pengguna saat ini pada setiap request.

Beberapa claim menggambarkan session alih-alih pengguna, seperti workspace tempat aplikasi multi-tenant bekerja. Untuk mengubahnya, berikan fungsi `claims` ke `refresh()`. Fungsi ini menerima salinan claims keluarga tersebut dan ID pengguna, lalu mengembalikan claims untuk access token baru dan untuk setiap refresh berikutnya dari keluarga tersebut. Fungsi ini dapat berupa async, dan dapat melempar error untuk menolak perubahan, sehingga refresh token tetap belum terpakai:

```typescript
@Post('workspace')
@HttpCode(200)
switchWorkspace(@Body() { refreshToken, workspaceId }: SwitchWorkspaceDto) {
  return this.tokenService.refresh(refreshToken, {
    claims: async (claims, userId) => {
      if (!(await this.workspacesService.isMember(userId, workspaceId))) {
        throw new ForbiddenException();
      }
      return { ...claims, workspace: workspaceId };
    },
  });
}
```

Service mengabaikan `amr`, `auth_time`, dan registered JWT claims (`sub`, `iss`, `exp`, dan lainnya) dari nilai yang dikembalikan fungsi tersebut: `amr` dan `auth_time` mempertahankan nilainya dari proses masuk, dan service mengatur yang lainnya seperti pada refresh biasa, sehingga peralihan tidak dapat mengubah pengguna atau menambahkan faktor kedua. Seperti dua refresh untuk token yang sama, peralihan dan refresh yang dikirim bersamaan dianggap sebagai penggunaan ulang, sehingga klien harus menunggu salah satu selesai sebelum memulai yang lain.

Service yang menandatangani access token berumur pendek dan meminta kliennya masuk kembali dapat menonaktifkan refresh token. Dengan `refreshToken` disetel ke `false`, `issue()` hanya mengembalikan `accessToken` dan `expiresIn`, dan tidak menyimpan apa pun, sehingga aplikasi tidak memerlukan `RefreshTokenStore`. Response endpoint token tidak memiliki refresh token: klien masuk kembali saat access token kedaluwarsa. `refresh()` dan `revoke()` melempar error yang menyatakan refresh token dinonaktifkan, dan `revokeAll()` tidak melakukan apa pun. Faktor kedua dan claim `amr` tetap bekerja seperti sebelumnya. Deklarasikan `refreshTokens: false` pada `AuthenticationTypes` juga, sehingga `issue()` bertipe mengembalikan `AccessTokenResult` alih-alih `TokenPair`:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    accessToken: {
      key: process.env.JWT_SECRET!,
      // ...
    },
    refreshToken: false,
  }),
}),
```

```typescript
@@filename(src/auth/auth-types)
declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    // ...
    refreshTokens: false;
  }
}
```

Opsi tersebut adalah yang dijalankan; deklarasi hanya memberi tahu kompiler. Aplikasi yang menyetel opsi tanpa deklarasi tidak mendapatkan refresh token saat runtime, bertipe sebagai string, dan `refresh()` melempar error terhadapnya. `refreshToken` yang disetel ke `false` tanpa `accessToken` tidak mengubah apa pun, dan mencatat peringatan saat startup.

Daftarkan controller:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  AuthController,
  EmailVerificationController,
  PasswordResetController,
  TokensController,
],
```

#### Tambahkan autentikasi dua faktor

Pelanggan dapat melindungi akun mereka dengan aplikasi autentikator (kata sandi sekali pakai berbasis waktu, atau TOTP). Konfigurasikan `mfa` di `AppModule`:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    mfa: {
      issuer: 'example.com',
      encryption: { keys: [process.env.TOTP_ENCRYPTION_KEY!] },
    },
  }),
}),
```

Server harus membaca kembali secret TOTP untuk memeriksa kode, sehingga tidak seperti kata sandi, secret ini tidak dapat di-hash. `MfaService` mengenkripsi setiap secret dengan AES-256-GCM sebelum mencapai penyimpanan, terikat pada penggunanya, dan mendekripsinya hanya untuk memverifikasi kode. Siapa pun yang memegang salinan basis data Anda, tetapi tanpa kuncinya, tidak dapat menghasilkan kode. Kunci wajib ada: mengonfigurasi `mfa` tanpa `encryption` akan melempar error saat startup. (`encryption: false` sengaja menyimpan teks biasa untuk pengujian.) Secret yang lebih pendek dari 128 bit tidak akan pernah lolos verifikasi: `enroll()` membuat 160 bit, tetapi secret yang diimpor dari sistem lain mungkin lebih pendek, dan penggunanya perlu mendaftarkan ulang.

Tambahkan kunci ke `.env`. Kunci string harus terdiri dari minimal 32 karakter data acak:

```bash
# Generate with: openssl rand -base64 32
TOTP_ENCRYPTION_KEY=
```

> info **Petunjuk** Untuk merotasi kunci, letakkan kunci baru di urutan pertama pada `keys` dan pertahankan kunci lama setelahnya. Kunci pertama mengenkripsi, setiap kunci yang tercantum mendekripsi, dan secret dienkripsi ulang dengan kunci baru saat digunakan. Hapus kunci lama setelah tidak ada lagi yang menggunakannya. Kunci tidak memerlukan nama: setiap secret terenkripsi mencatat id yang diturunkan dari kuncinya.

Autentikasi dua faktor nonaktif kecuali `mfa` dikonfigurasi. Tanpanya, `MfaService.isEnrolled()` menjawab `false` tanpa membaca penyimpanan, sehingga proses masuk tidak pernah meminta kode, dan setiap method `MfaService` lainnya melempar `MFA is not configured` sebelum menyentuh penyimpanan. Menghapus `mfa` dari opsi menonaktifkan autentikasi dua faktor bagi setiap pelanggan, termasuk yang sudah mendaftarkan autentikator.

Endpoint MFA mendaftarkan autentikator, mengonfirmasinya, dan menyelesaikan proses masuk:

```typescript
@@filename(src/auth/mfa.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Authenticate, CurrentUser, MfaService, Public, SignInService } from '@nestjs/authentication';
import type { User } from '../users/user.js';

@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly mfaService: MfaService,
    private readonly signInService: SignInService,
  ) {}

  // Returns the otpauth:// URI for the web app to show as a QR code,
  // and the secret for people who type it in instead.
  @Post('enroll')
  enroll(@CurrentUser() user: User) {
    return this.mfaService.enroll(user.id, user.email);
  }

  // A new phone. The current authenticator keeps working until /confirm
  // receives a code from the new one.
  @Authenticate({ mfa: true })
  @Post('replace')
  replace(@CurrentUser() user: User) {
    return this.mfaService.enroll(user.id, user.email, { replace: true });
  }

  // The first code proves the authenticator works, and that this browser has
  // it: the session passes the second factor from here on, under a new cookie.
  // Recovery codes are shown once.
  @Post('confirm')
  @HttpCode(200)
  async confirm(@CurrentUser('id') userId: string, @Body('code') code: string) {
    if (!(await this.signInService.confirmMfa(userId, code))) {
      throw new UnauthorizedException('Invalid code');
    }
    return { recoveryCodes: await this.mfaService.generateRecoveryCodes(userId) };
  }

  // Second step of signing in. A pending session counts as signed in
  // nowhere, so the route is public: completeMfa() reads the session cookie.
  @Public()
  @Post('verify')
  @HttpCode(200)
  async verify(@Body('code') code: string | undefined, @Body('recoveryCode') recoveryCode: string | undefined) {
    const issued = await this.signInService.completeMfa({ code, recoveryCode });
    if (!issued) {
      throw new UnauthorizedException('Invalid code');
    }
    return { mfa: issued.session.mfa };
  }
}
```

- `enroll()` menyimpan secret baru yang belum dikonfirmasi, dan mengembalikannya bersama URI `otpauth://` yang ditampilkan aplikasi web sebagai kode QR. Setelah autentikator dikonfirmasi, `enroll()` menolak menimpanya dan melempar `MfaAlreadyEnrolledError`, yang dijawab module dengan 409, `Authenticator already enrolled`. Menimpanya akan menonaktifkan autentikasi dua faktor hingga yang baru dikonfirmasi.
- `replace` menangani ponsel baru. `enroll()` dengan `replace: true` menyiapkan secret kedua, dan autentikator saat ini tetap berfungsi hingga `confirm()` menerima kode dari yang baru. `@Authenticate()` dengan `mfa: true` membuat route memerlukan faktor kedua yang terverifikasi, sehingga kata sandi yang dicuri saja tidak dapat mengganti autentikator milik orang lain.
- `SignInService.confirmMfa()` mengaktifkan autentikator setelah menghasilkan kode yang valid, sehingga secret yang salah ketik tidak dapat mengunci siapa pun. Kode tersebut juga membuktikan peramban ini memiliki autentikator, sehingga session menjadi terverifikasi di bawah cookie baru: pelanggan dapat langsung menggunakan route yang memerlukan faktor kedua tanpa masuk kembali. Konfirmasi yang dikirim dengan bearer token, yang tidak memiliki session, hanya mengaktifkan autentikator. Sepuluh kode pemulihan yang dikembalikan route hanya ditampilkan kali ini saja, dan disimpan menggunakan hash lambat yang diberi salt dengan id pelanggan, sehingga salinan basis data tidak mengungkapkannya.
- Setelah autentikator dikonfirmasi, `SignInService.signIn()` membuat session **pending** untuk pengguna tersebut. Session pending belum dianggap masuk di mana pun: route yang memerlukan pengguna menjawab dengan 401 dan `"errorCode": "mfa_required"`, yang memberi tahu aplikasi web untuk meminta kode. Itu sebabnya `verify` diberi `@Public()`. `completeMfa()` membaca session dari cookie peramban ini, memeriksa kode atau kode pemulihan, dan merotasi session ke id baru dengan `mfa: 'verified'`, lalu menyetel cookie baru. Session pending kedaluwarsa setelah 10 menit (`mfa.pendingTtl`), bukan setelah 14 hari seperti `session.absoluteTtl`: cookie pending hanyalah setengah kredensial. Memverifikasi kode memberikan session masa berlaku penuhnya.
- `completeMfa()` hanya bekerja pada cookie session. Request dengan bearer token tanpa cookie mendapatkan 401.
- Kode diterima 30 detik sebelum atau sesudah waktu saat ini, dan setiap kode hanya berfungsi sekali. Setelah 5 kode salah dalam 15 menit, akun menolak setiap kode, termasuk yang benar, hingga jendela waktu tersebut berlalu. Setiap percobaan dihitung sebelum diperiksa, sehingga pengiriman tebakan secara paralel tidak dapat menghindari batas tersebut.

Faktor kedua yang terverifikasi juga dapat diwajibkan untuk route tertentu, yang disebut autentikasi step-up. Toko ini mewajibkannya untuk mengubah alamat email, karena itulah cara akun dipulihkan. Alamat baru tiba di `EmailDto` dari [Reset kata sandi yang terlupakan](/security/authentication#atur-ulang-kata-sandi-yang-terlupa). Tambahkan route dengan `@Authenticate()`:

```typescript
@@filename(src/users/me.controller)
import { Body, ConflictException, Controller, Get, Patch } from '@nestjs/common';
import { Authenticate, CurrentUser, EmailVerificationService } from '@nestjs/authentication';
import { EmailDto } from '../auth/auth.dto.js';
import type { User } from './user.js';
import { UsersRepository } from './users.repository.js';

@Controller('me')
export class MeController {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly emailVerificationService: EmailVerificationService,
  ) {}

  @Get()
  me(@CurrentUser() user: User) {
    return user;
  }

  // The email address is how an account is recovered: changing it needs a
  // session (or token) that passed the second factor.
  @Authenticate({ mfa: true })
  @Patch('email')
  async changeEmail(@CurrentUser('id') userId: string, @Body() body: EmailDto) {
    if (await this.usersRepository.findByEmail(body.email)) {
      throw new ConflictException('Email already registered');
    }
    const user = await this.usersRepository.updateEmail(userId, body.email);
    if (user) {
      // The new address is unverified until the customer uses this link.
      await this.emailVerificationService.send(user);
    }
    return user;
  }
}
```

Dengan schema Zod:

```typescript
@@filename(src/users/me.controller)
import { emailSchema, type EmailDto } from '../auth/auth.schemas.js';
// ...
@Authenticate({ mfa: true })
@Patch('email')
async changeEmail(@CurrentUser('id') userId: string, @Body({ schema: emailSchema }) body: EmailDto) {
  // ...
}
```

Setiap route sudah memerlukan pengguna yang masuk; `@Authenticate()` menyesuaikan caranya. Dengan `mfa: true`, cookie session lolos setelah terverifikasi. Pelanggan yang belum mendaftarkan autentikator tidak dapat melewatinya, sehingga aplikasi web meminta mereka mendaftar terlebih dahulu.

Alamat baru belum terverifikasi, sehingga route mengirimkan tautan verifikasi ke alamat tersebut, dan pelanggan tidak dapat membuat pesanan hingga mereka menggunakannya. Tautan yang dikirim ke alamat lama berhenti berfungsi: tautan tersebut hanya memverifikasi alamat tempat tautan dikirim.

Aplikasi seluler tidak boleh menjadi celah untuk melewati faktor kedua, dan memang tidak bisa: seperti `signIn()`, `TokenService.issue()` tidak memberikan token kepada pelanggan dengan autentikator terkonfirmasi tanpa kode. Ia menjawab 401 dengan `"errorCode": "mfa_required"`, yang memberi tahu aplikasi untuk memintanya. Aplikasi kemudian mengirimkan kembali kata sandi beserta kodenya. Tambahkan kode ke body:

```typescript
@@filename(src/auth/auth.dto)
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

// ...

/** The mobile app's sign-in: a password, and a code once the customer has an authenticator. */
export class TokenRequestDto extends SignInDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  recoveryCode?: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
/** The mobile app's sign-in: a password, and a code once the customer has an authenticator. */
export const tokenRequestSchema = signInSchema.extend({
  code: z.string().optional(),
  recoveryCode: z.string().optional(),
});
export type TokenRequestDto = z.infer<typeof tokenRequestSchema>;
```

Dan teruskan sebagai `secondFactor`:

```typescript
@@filename(src/auth/tokens.controller)
@Post()
@HttpCode(200)
async issue(@Body() body: TokenRequestDto) {
  const user = await this.credentialsService.verify(body.email, body.password);
  if (!user) {
    throw new UnauthorizedException('Invalid email or password');
  }
  return this.tokenService.issue(user.id, {
    method: 'password',
    // `amr` goes into this access token and into every refreshed one.
    claims: { amr: ['pwd'] },
    // Checked only for customers with an authenticator.
    secondFactor: { code: body.code, recoveryCode: body.recoveryCode },
  });
}
```

```typescript
@@filename(src/auth/tokens.controller)
import { tokenRequestSchema, type TokenRequestDto } from './auth.schemas.js';
// ...
@Post()
@HttpCode(200)
async issue(@Body({ schema: tokenRequestSchema }) body: TokenRequestDto) {
  // ...
}
```

Request tanpa kode tidak dihitung sebagai percobaan yang gagal, sehingga aplikasi dapat mengetahui apakah request tersebut memerlukan kode. Kode yang terverifikasi menambahkan `mfa` ke klaim `amr`. `JwtBearerProvider` memperlakukan token yang `amr`-nya berisi `mfa`, `otp`, atau `hwk` sebagai terverifikasi, sehingga token tersebut dapat melewati route `mfa: true`. Token yang di-refresh membawa `amr` yang sama dengan proses masuk yang memulai family-nya, sehingga aplikasi mobile yang masuk menggunakan kode tetap terverifikasi hingga refresh token-nya kedaluwarsa atau dicabut. `issue()` tidak pernah mengambil ketiga nilai tersebut dari `claims` Anda sendiri: ia membuangnya, disertai peringatan di log, dan hanya menambahkan `mfa` setelah memverifikasi kode, sehingga aplikasi tidak dapat menerbitkan token terverifikasi secara tidak sengaja.

Daftarkan controller tersebut:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  // ...
  TokensController,
  MfaController,
],
```

##### Nonaktifkan autentikasi dua faktor

`MfaService.disable()` menghapus authenticator dan kode pemulihan milik pelanggan, lalu memancarkan `mfa-disabled`. Tambahkan route ke `MfaController`, dengan `SessionService` dan `TokenService` di-inject ke dalam constructor-nya:

```typescript
@@filename(src/auth/mfa.controller)
// Takes a verified session and a fresh code: a session left signed in on a
// shared computer isn't enough.
@Authenticate({ mfa: true })
@Post('disable')
@HttpCode(204)
async disable(
  @CurrentUser('id') userId: string,
  @CurrentSession() current: SessionRecord,
  @Body('code') code: string,
) {
  if (!(await this.mfaService.verifyTotp(userId, code))) {
    throw new UnauthorizedException('Invalid code');
  }
  await this.mfaService.disable(userId);
  // The other sessions and refresh tokens passed the second factor, and still would.
  await this.sessionService.revokeAll(userId, { except: current.id });
  await this.tokenService.revokeAll(userId);
}
```

- `@Authenticate()` dengan `mfa: true` adalah batas minimum: tanpanya, kata sandi yang dicuri saja sudah cukup untuk menonaktifkan faktor kedua. Kunci API tidak pernah dapat melewatinya. Namun, ini tidak membuktikan pelanggan sedang berada di depan papan ketik saat ini: sebuah sesi tetap terverifikasi sepanjang masa hidupnya. Jadi route tersebut juga meminta kode. `verifyTotp()` mengembalikan `false` untuk kode yang salah, dihitung ke batas penguncian (lockout) yang sama seperti saat masuk, dan setiap kode hanya berlaku satu kali.
- `disable()` menghapus setiap kode pemulihan bersama authenticator, serta membuang pengganti yang disiapkan oleh `replace` yang belum pernah dikonfirmasi. Mendaftar kembali dimulai dari awal, dengan sekumpulan kode pemulihan baru.
- `disable()` membiarkan sesi dan token tetap utuh. Sesi terverifikasi pelanggan lainnya akan terus melewati route `mfa: true`, begitu pula family refresh-token mereka, yang `amr`-nya tetap menyimpan `mfa` pada setiap refresh. Route ini mengakhirinya, sambil mempertahankan sesi browser saat ini. Access token yang sudah diterbitkan tetap berlaku hingga kedaluwarsa. Jika dikirim dengan bearer token, request tidak memiliki session id untuk dipertahankan: semua sesi berakhir, dan `TokenService.revokeAll()` juga mengeluarkan klien tersebut.
- Sesi yang masih menunggu faktor keduanya tidak dapat menyelesaikannya, karena tidak ada lagi authenticator untuk memeriksa kode. `revokeAll()` mengakhirinya bersama sesi lainnya.
- Pelanggan yang pendaftarannya belum pernah dikonfirmasi tidak memiliki sesi terverifikasi, sehingga route ini menolaknya. Untuk membatalkan pendaftaran tersebut, panggil `disable()` dari route tanpa syarat itu selama `isEnrolled()` bernilai `false`, atau panggil `enroll()` lagi.

#### Tambahkan "Sign in with Google"

> info **Petunjuk** Bagian ini memasukkan pengguna di browser menggunakan cookie sesi. Untuk API dengan bearer token, di mana aplikasi web atau mobile mendapatkan ID token dari library masuk milik Google sendiri dan API menukarnya dengan JWT miliknya sendiri, ikuti [Tambahkan login Google ke API Node.js](/tutorials/google-login).

Di konsol Google Cloud, buat OAuth client ID bertipe **Web application**, lalu tambahkan authorized redirect URI ini (serta URI produksi saat Anda melakukan deploy):

```bash
http://localhost:3000/auth/oidc/google/callback
```

Tambahkan kredensial klien ke `.env`, di sebelah `APP_URL`:

```bash
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

Saat pertama kali seseorang masuk dengan Google, aplikasi Anda harus menentukan akun lokal mana yang menjadi pemilik akun Google tersebut. Simpan tautan itu sebagai pasangan (provider, subject), di mana subject adalah id stabil dari Google untuk akun tersebut. Email dapat berubah; subject tidak. Tambahkan tabel identities ke repository:

```typescript
@@filename(src/users/users.repository)
@Injectable()
export class UsersRepository {
  private readonly rows = new Map<string, UserRow>();
  /** `provider:subject` → user id, e.g. `google:1098...` */
  private readonly identities = new Map<string, string>();

  // ...

  async findByIdentity(provider: string, subject: string): Promise<User | null> {
    const id = this.identities.get(`${provider}:${subject}`);
    return id ? this.findById(id) : null;
  }

  async linkIdentity(id: string, provider: string, subject: string): Promise<User | null> {
    this.identities.set(`${provider}:${subject}`, id);
    return this.findById(id);
  }
```

Package ini meminta keputusan tersebut kepada `OidcAccountResolver`:

```typescript
@@filename(src/auth/account-linker)
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  OidcAccountResolver,
  type OAuthTokens,
  type OidcProfile,
  type OidcResolveContext,
} from '@nestjs/authentication';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class AccountLinker extends OidcAccountResolver {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('oidc', this);
  }

  async resolveUser(profile: OidcProfile, _tokens: OAuthTokens, { linkTo }: OidcResolveContext) {
    const linked = await this.usersRepository.findByIdentity(profile.provider, profile.subject);

    // "Connect Google" from the account page: link to the signed-in customer.
    if (linkTo) {
      if (linked && linked.id !== linkTo.id) {
        throw new ConflictException('This Google account belongs to another customer');
      }
      return this.usersRepository.linkIdentity(linkTo.id, profile.provider, profile.subject);
    }

    // A returning Google account: sign in the user it is linked to.
    if (linked) {
      return linked;
    }

    // First visit. Trust only an address Google verified, or anyone could
    // claim any account.
    if (!profile.email || !profile.emailVerified) {
      return null; // 403
    }
    const existing = await this.usersRepository.findByEmail(profile.email);
    if (!existing) {
      const user = await this.usersRepository.create(profile.email, { emailVerified: true });
      return this.usersRepository.linkIdentity(user.id, profile.provider, profile.subject);
    }
    // Link by email only if the account's owner proved the address to us too.
    // Otherwise whoever signed up with it, with a password of their choosing,
    // would share the account with the customer.
    if (!existing.emailVerified) {
      throw new ForbiddenException('Sign in with your password, then connect Google from your account');
    }
    return this.usersRepository.linkIdentity(existing.id, profile.provider, profile.subject);
  }
}
```

Penautan berdasarkan email mengharuskan kedua belah pihak telah memverifikasi alamat tersebut:

- **Google harus sudah memverifikasinya** (`profile.emailVerified`). Jika tidak, siapa pun dapat membuat akun Google dengan alamat pelanggan dan mengambil alih akun mereka di toko. Mengembalikan `null` akan menolak proses masuk dengan status 403.
- **Akun toko juga harus sudah memverifikasinya** (`existing.emailVerified`). Jika tidak, seseorang dapat mendaftar terlebih dahulu dengan alamat pelanggan dan kata sandi pilihan mereka, lalu tetap memiliki akses begitu pelanggan masuk dengan Google. Ini disebut account pre-hijacking. Akun yang dibuat dengan kata sandi belum terverifikasi hingga pemiliknya membuka [tautan verifikasi](/security/authentication#verifikasi-alamat-email), atau [mengatur ulang kata sandi](/security/authentication#atur-ulang-kata-sandi-yang-terlupa). Sampai saat itu, akun akan menerima 403 yang meminta pelanggan masuk dengan kata sandi mereka dan menghubungkan Google dari akun mereka.

Menghubungkan Google ke akun yang sedang dimasuki pelanggan tidak memerlukan kecocokan email sama sekali. Package ini menyebutnya alur tautan (link flow): tombol "Connect Google" di aplikasi web mengarah ke `GET /auth/oidc/google/login?link=true`. Package ini hanya memulainya untuk sesi yang sudah masuk sepenuhnya, dan bukan dari halaman situs lain yang akan menerima 403: tautan akan melampirkan akun Google apa pun yang sedang masuk di browser ini. Pada callback, ia memeriksa apakah sesi yang sama masih aktif, lalu memanggil `resolveUser()` dengan `linkTo`, yaitu pengguna yang sedang masuk. Resolver menautkan akun Google kepada mereka, kecuali akun tersebut sudah menjadi milik pelanggan lain. Sesi tetap seperti semula, dan browser diarahkan ke `redirectTo`.

Aktifkan OpenID Connect dengan preset `google()` dan URL tujuan pengalihan kembali dari Google ke browser. `:provider` mewakili nama provider, sehingga satu route callback melayani setiap provider yang Anda tambahkan:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    oidc: {
      // The callback route of OidcController, registered with Google.
      callbackUrl: `${process.env.APP_URL}/auth/oidc/:provider/callback`,
      providers: {
        google: google({
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        }),
      },
    },
  }),
}),
```

Route-route tersebut adalah milik Anda, sehingga ditempatkan bersama route Anda lainnya, di bawah prefix, versi, dan throttling Anda. `OidcService.start()` membangun pengalihan ke Google dan `finish()` menangani callback; sebuah controller mengekspos keduanya:

```typescript
@@filename(src/auth/oidc.controller)
import { Controller, Get, Param, Query, Redirect } from '@nestjs/common';
import { OidcService, Public } from '@nestjs/authentication';

@Public()
@Controller('auth/oidc')
export class OidcController {
  constructor(private readonly oidcService: OidcService) {}

  // "Sign in with Google" links here. With ?link=true, "Connect Google"
  // links the Google account to the signed-in customer instead.
  @Get(':provider/login')
  @Redirect()
  login(@Param('provider') provider: string, @Query('redirectTo') redirectTo?: string, @Query('link') link?: string) {
    return this.oidcService.start(provider, { redirectTo, link: link === 'true' });
  }

  // Where Google sends the browser back.
  @Get(':provider/callback')
  @Redirect()
  callback(@Param('provider') provider: string, @Query() query: Record<string, string>) {
    return this.oidcService.finish(provider, query);
  }
}
```

- `GET /auth/oidc/google/login?redirectTo=/orders` mengarahkan browser ke Google. Tombol "Sign in with Google" pada aplikasi web hanyalah tautan biasa ke route ini. `start()` menggunakan alur kode otorisasi (authorization code flow) dengan PKCE, `state`, dan `nonce`. Transaksi login disimpan di sisi server di bawah `state`, dan browser menerima sebuah secret yang hash SHA-256-nya adalah `state`, dalam cookie `HttpOnly` bernama `__Host-oidc_tx`, selama 10 menit.
- `GET /auth/oidc/google/callback` adalah tempat Google mengarahkan browser kembali. `finish()` memeriksa bahwa `state` di query adalah hash dari secret di cookie browser (sehingga tidak ada seorang pun yang dapat menyelesaikan login yang tidak mereka mulai di browser ini, bahkan dengan URL callback yang dibaca dari log atau riwayat browser), menukar kode, memverifikasi tanda tangan ID token terhadap kunci publik yang diterbitkan Google, serta memeriksa issuer, audience, kedaluwarsa, dan nonce-nya. Jika Google tidak dapat dijangkau, atau merespons dengan endpoint yang bukan https, jawabannya adalah 502, bukan 401. Kemudian ia memanggil `resolveUser()`, memasukkan pengguna melalui `SignInService` (sehingga pelanggan dengan authenticator mendapatkan sesi tertunda), dan mengembalikan pengalihan ke `redirectTo`, atau ke `/`. Hanya path relatif yang diterima sebagai `redirectTo`, sehingga proses login tidak dapat diubah menjadi open redirect.
- Keduanya membaca request dan mengatur cookie melalui HTTP adapter Nest, lalu mengembalikan apa yang diharapkan `@Redirect()`, sehingga controller bekerja baik di Express maupun Fastify, tanpa `@Req()` atau `@Res()`.

Daftarkan controller dan resolver di `AuthModule`:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  // ...
  MfaController,
  OidcController,
],
providers: [
  // ...
  PasswordResetMailer,
  AccountLinker,
],
```

Preset `github()` bekerja dengan cara yang sama. `microsoft()` juga menerima tenant id direktori Anda sebagai opsi `tenant`, di sebelah `clientId` dan `clientSecret`: sebuah GUID dari halaman Overview pada Microsoft Entra admin center, seperti `process.env.ENTRA_TENANT_ID`. Domain, atau nilai multi-tenant `common`, `organizations`, dan `consumers`, akan gagal saat startup: untuk nilai-nilai tersebut, Microsoft menerbitkan issuer yang berbeda dari yang diminta, dan setiap proses masuk akan gagal. Tambahkan mereka di sebelah `google` pada `providers`, lalu daftarkan URL callback pada masing-masing provider dengan mengganti `google` menggunakan nama provider-nya.

Aplikasi yang disajikan di bawah beberapa domain, seperti satu domain per pelanggan, tidak dapat menyebutkan satu URL callback tunggal: login yang dimulai pada satu domain harus kembali ke domain tersebut. Sebagai gantinya, teruskan sebuah fungsi dari request sebagai `callbackUrl`. `start()` memanggilnya saat login, dan `finish()` memanggilnya lagi saat callback, sehingga fungsi tersebut harus mengembalikan URL yang sama untuk keduanya. Bandingkan host dengan daftar domain Anda sendiri alih-alih mempercayai header, dan daftarkan setiap URL yang dapat dikembalikannya pada setiap provider:

```typescript
@@filename(src/app.module)
oidc: {
  callbackUrl: ({ headers }) => {
    const host = CUSTOMER_DOMAINS.find((domain) => domain === headers.host);
    if (!host) {
      throw new NotFoundException();
    }
    return `https://${host}/auth/oidc/:provider/callback`;
  },
  providers: {
    // ...
  },
},
```

Fungsi tersebut juga dapat berupa `async`, untuk mencari domain di basis data Anda. Apa pun yang dilemparkannya akan menjadi respons login, seperti 404 di atas untuk domain yang tidak dilayani aplikasi, dan URL yang tidak absolut akan menggagalkan login dengan error yang menyebutkan nama fungsi tersebut. Cookie `__Host-oidc_tx` dimiliki oleh domain yang mengaturnya, sehingga login selesai di domain tempat ia dimulai. Jika fungsi pernah mengembalikan URL lain pada callback, provider akan menolak kode, dan callback akan menerima 401. Di balik proxy yang menulis ulang host, baca header yang diteruskannya sebagai gantinya, seperti `X-Forwarded-Host`, dan hanya dari proxy yang Anda percayai.

Beberapa aplikasi baru mengetahui provider mereka saat runtime. Aplikasi yang dijual ke bisnis mungkin memberi setiap pelanggan klien OIDC sendiri, atau membiarkan mereka membawa identity provider mereka sendiri, yang diatur dari halaman admin dan disimpan di basis data Anda. Sebagai gantinya, teruskan sebuah fungsi dari nama provider sebagai `providers`. `start()` memanggilnya saat login, dan `finish()` memanggilnya lagi saat callback. Kembalikan konfigurasi provider, atau `undefined` untuk nama yang tidak Anda layani, yang akan mendapatkan 404:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  imports: [TenantsModule],
  inject: [TenantsRepository],
  useFactory: (tenantsRepository: TenantsRepository) => ({
    // ...
    oidc: {
      callbackUrl: `${process.env.APP_URL}/auth/oidc/:provider/callback`,
      // GET /auth/oidc/acme/login signs in through Acme's own client.
      providers: async (name) => {
        const tenant = await tenantsRepository.findByKey(name);
        return tenant ? { issuer: tenant.issuer, clientId: tenant.clientId, clientSecret: tenant.clientSecret } : undefined;
      },
    },
  }),
}),
```

Konfigurasi dicari kembali saat callback alih-alih disimpan bersama data login, sehingga secret yang Anda rotasi di basis data digunakan sejak panggilan berikutnya, termasuk oleh login yang sedang berlangsung. Setiap konfigurasi yang dikembalikan fungsi mendapatkan pemeriksaan yang sama seperti bentuk objek saat startup: konfigurasi tanpa `clientId`, atau tanpa `clientSecret` kecuali `tokenEndpointAuthMethod`-nya adalah `'none'`, akan menggagalkan login dengan error yang menyebutkan nama fungsi tersebut. Fungsi ini berjalan pada setiap login dan callback, jadi lakukan cache pada pencarian jika lambat. Package ini melakukan cache pada dokumen discovery dan kunci setiap provider berdasarkan issuer, sehingga pelanggan yang masuk melalui provider yang sama dapat berbagi keduanya.

Identitas ditautkan berdasarkan (provider, subject), dan provider adalah namanya, sehingga setiap nama harus mewakili satu klien dari satu provider. Sertakan nama pelanggan di dalam nama tersebut, seperti `acme` di atas, alih-alih menggunakan satu nama seperti `okta` untuk provider setiap pelanggan: dua provider pelanggan dapat menghasilkan subject yang sama. Ketika pelanggan membawa identity provider mereka sendiri, dua hal lagi berubah:

- **Provider mereka menjamin alamat apa pun yang mereka inginkan.** Ia dapat menandai alamat mana pun sebagai terverifikasi, termasuk alamat pengguna milik pelanggan lain. Resolver di atas menautkan akun berdasarkan email terverifikasi. Dengan provider yang dikontrol oleh pelanggan Anda, tautkan berdasarkan email hanya ke akun milik pelanggan itu sendiri, atau jangan ditautkan sama sekali.
- **Issuer adalah input pengguna.** Package ini mengambil dokumen discovery, kunci, dan token dari URL yang disebutkan konfigurasi, dan tidak ada yang mencegah request tersebut menjangkau jaringan Anda sendiri. Periksa issuer yang dimasukkan pelanggan terhadap daftar provider yang Anda dukung sebelum menyimpannya.

#### Tambahkan sign-in dengan passkey

Passkey memungkinkan pelanggan masuk (sign in) menggunakan sidik jari, wajah, atau PIN perangkat mereka, tanpa kata sandi yang perlu diingat atau rawan phishing: browser hanya menggunakan passkey pada situs tempat passkey tersebut dibuat. Package ini mengimplementasikan WebAuthn menggunakan fitur bawaan Node.js. `PasskeyService` membuat opsi yang dibutuhkan browser dan memeriksa apa yang dikembalikan oleh browser; route Anda meneruskan keduanya.

Aktifkan passkey dengan situs yang memilikinya:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    passkey: {
      // The site's domain: passkeys work on it and on its subdomains.
      rpId: 'example.com',
      // The name the device shows when it asks for the fingerprint.
      rpName: 'Cat Store',
      // The pages that may register passkeys and sign in with them.
      origins: [process.env.APP_URL!],
    },
  }),
}),
```

Pelanggan menambahkan passkey saat sedang masuk, lalu masuk dengannya di lain waktu. Masing-masing memerlukan sepasang route: satu mengembalikan opsi dengan challenge baru, dan satu lagi menerima apa yang ditandatangani oleh perangkat.

```typescript
@@filename(src/auth/passkey.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, UnauthorizedException } from '@nestjs/common';
import {
  CurrentUser,
  PasskeyService,
  Public,
  type PasskeyAuthenticationResponse,
  type PasskeyRegistrationResponse,
} from '@nestjs/authentication';
import type { User } from '../users/user.js';

@Controller('auth/passkeys')
export class PasskeyController {
  constructor(private readonly passkeyService: PasskeyService) {}

  // A signed-in customer adds a passkey to their account.
  @Post('registration/options')
  @HttpCode(200)
  registrationOptions(@CurrentUser() user: User) {
    return this.passkeyService.registrationOptions({ id: user.id, name: user.email });
  }

  // A registration the service refuses throws PasskeyError, which the module answers with a 401.
  @Post('registration')
  async register(@CurrentUser() user: User, @Body() body: PasskeyRegistrationResponse) {
    const passkey = await this.passkeyService.verifyRegistration(user.id, body);
    return { id: passkey.id, createdAt: passkey.createdAt };
  }

  @Get()
  async list(@CurrentUser() user: User) {
    const passkeys = await this.passkeyService.listPasskeys(user.id);
    return passkeys.map(({ id, createdAt, lastUsedAt }) => ({ id, createdAt, lastUsedAt }));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: User, @Param('id') id: string) {
    await this.passkeyService.removePasskey(user.id, id);
  }

  // Anyone can ask to sign in: the browser offers the passkeys it holds for the site.
  @Public()
  @Post('authentication/options')
  @HttpCode(200)
  authenticationOptions() {
    return this.passkeyService.authenticationOptions();
  }

  @Public()
  @Post('authentication')
  @HttpCode(200)
  async authenticate(@Body() body: PasskeyAuthenticationResponse) {
    const result = await this.passkeyService.authenticate(body);
    if (!result) {
      throw new UnauthorizedException('Passkey refused');
    }
    return { mfaRequired: result.session.mfa === 'pending' };
  }
}
```

Daftarkan controller tersebut:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  // ...
  OidcController,
  PasskeyController,
],
```

Opsi dan jawabannya dikirim sebagai JSON, dalam format yang dibaca dan ditulis sendiri oleh browser. Aplikasi web tidak memerlukan library apa pun:

```typescript
@@filename(passkeys)
const post = (path: string, body?: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  }).then((res) => res.json());

// "Add a passkey", for a signed-in customer.
export async function addPasskey() {
  const options = await post('/auth/passkeys/registration/options');
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
  });
  return post('/auth/passkeys/registration', (credential as PublicKeyCredential).toJSON());
}

// "Sign in with a passkey".
export async function signInWithPasskey() {
  const options = await post('/auth/passkeys/authentication/options');
  const assertion = await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
  });
  return post('/auth/passkeys/authentication', (assertion as PublicKeyCredential).toJSON());
}
```

- **Registrasi** meminta kredensial yang dapat ditemukan (discoverable credential) kepada perangkat, sehingga saat masuk nanti tidak diperlukan alamat email terlebih dahulu. `registrationOptions()` mencantumkan passkey pelanggan yang sudah ada sebagai dikecualikan (excluded), sehingga perangkat yang sudah menyimpannya akan memberi tahu alih-alih menambahkan yang kedua. `verifyRegistration()` memeriksa challenge, origin, dan situs, menerima kunci ES256, RS256, dan EdDSA, lalu menyimpan passkey untuk pengguna yang Anda berikan, yang harus merupakan pengguna tempat opsi tersebut dibuat. Metode ini tidak meminta attestation: store tidak mengetahui merek atau jenis perangkat tersebut.
- **Proses masuk (signing in)** melalui `SignInService`, seperti faktor pertama lainnya, dengan `passkey` sebagai `method` pada event `sign-in`. Pelanggan yang menggunakan aplikasi authenticator tetap mendapatkan sesi tertunda (pending session): passkey tidak melewati [autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor).
- **Setiap challenge hanya berlaku satu kali**, selama 5 menit (opsi `timeout`). Service mengambilnya dari store dalam satu langkah sebelum memeriksa hal lain, sehingga jawaban yang sama jika dikirim dua kali akan ditolak pada percobaan kedua.
- **Perangkat harus memverifikasi pelanggan**, menggunakan sidik jari, wajah, atau PIN: `userVerification` secara default bernilai `'required'`, dan jawaban tanpanya akan ditolak. Dengan `'preferred'`, perangkat yang hanya memeriksa keberadaan seseorang juga diterima, sehingga passkey saja tidak lagi membuktikan siapa yang menggunakannya.
- **Proses masuk hanya berfungsi di browser yang meminta opsinya.** `authenticationOptions()` menyetel cookie transaksi, `__Host-passkey_tx`, dan menolak request yang dikirim dari halaman situs lain dengan status 403, seperti halnya proses masuk. Tanpa cookie tersebut, `authenticate()` menolak jawaban sebelum challenge digunakan. Dengan `bindToBrowser: false`, tidak ada cookie yang disetel, ditujukan bagi pemanggil di luar HTTP.
- **Satu jawaban untuk setiap penolakan.** `authenticate()` mengembalikan `null` untuk passkey yang tidak dikenal, tanda tangan yang salah, challenge yang sudah digunakan atau kedaluwarsa, dan lainnya, serta hanya event `passkey-refused` yang menyatakan penyebabnya melalui `reason`.
- **Passkey yang disinkronkan antarperangkat melaporkan penghitung tanda tangan (signature counter) sebesar 0**, dan penghitung yang tetap bernilai 0 diterima. Penghitung yang memang dipelihara oleh authenticator harus bertambah setiap kali masuk, atau jawaban akan ditolak sebagai kemungkinan salinan.

Masuk dengan passkey melewati kode sign-in Anda sendiri, sehingga belum ada yang memeriksa apakah akun tersebut masih boleh masuk. Untuk menolak akun yang ditutup atau ditangguhkan, daftarkan `PasskeyHandler`. Ini bersifat opsional, dan `authenticate()` akan menanyakannya sebelum memasukkan pengguna:

```typescript
@@filename(src/auth/passkey-accounts)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, PasskeyHandler } from '@nestjs/authentication';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class PasskeyAccounts extends PasskeyHandler {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passkey', this);
  }

  // Return null to refuse: an account that was closed since the passkey was added.
  resolveUser(userId: string) {
    return this.usersRepository.findById(userId);
  }
}
```

Tambahkan ke provider pada `AuthModule`. Penolakan akan memicu event `passkey-refused` dengan `refused` sebagai alasannya.

Passkey juga dapat mengonfirmasi bahwa pelanggan yang sedang masuk adalah orang yang berada di depan keyboard, sebelum melakukan tindakan sensitif, tanpa memulai sesi baru. Teruskan id pelanggan ke kedua pemanggilan: `authenticationOptions({{ '{' }} userId {{ '}' }})` hanya menawarkan passkey milik mereka, dan `verifyAuthentication()` menolak passkey milik orang lain:

```typescript
@Post('confirm')
@HttpCode(200)
async confirm(@CurrentUser() user: User, @Body() body: PasskeyAuthenticationResponse) {
  const proof = await this.passkeyService.verifyAuthentication(body, { userId: user.id });
  if (!proof) {
    throw new UnauthorizedException('Passkey refused');
  }
  // proof.userVerified says whether the device checked the customer, not only that someone was there.
}
```

Passkey dan challenge-nya disimpan di memori hingga Anda memberinya store, seperti hal lainnya di halaman ini. Keduanya dikelola oleh kontrak `passkeys`, yang hanya diperlukan oleh aplikasi yang mengonfigurasi `passkey`. Setelah Anda [menyimpan sesi dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda), tambahkan dua tabel ke schema-nya:

```typescript
@@filename(src/database/schema)
import { bigint } from 'drizzle-orm/pg-core';
// ...
export const passkeys = pgTable(
  'passkeys',
  {
    // The credential id the device chose: unique across users.
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    // Random, and the same for all of a user's passkeys.
    userHandle: text('user_handle').notNull(),
    publicKey: text('public_key').notNull(),
    algorithm: text('algorithm', { enum: ['ES256', 'RS256', 'EdDSA'] }).notNull(),
    // An unsigned 32-bit counter doesn't fit an `integer`.
    counter: bigint('counter', { mode: 'number' }).notNull(),
    transports: text('transports').array(),
    createdAt: at('created_at').notNull(),
    lastUsedAt: at('last_used_at'),
  },
  (table) => [index('passkeys_user_id_idx').on(table.userId)],
);

export const passkeyChallenges = pgTable(
  'passkey_challenges',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['registration', 'authentication'] }).notNull(),
    userId: text('user_id'),
    userHandle: text('user_handle'),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [index('passkey_challenges_expires_at_idx').on(table.expiresAt)],
);
```

Kemudian implementasikan `PasskeyStore` pada store, dan daftarkan sebagai `passkeys` di samping kontrak lainnya:

```typescript
@@filename(src/auth/drizzle-authentication.store)
import { and, eq, lt } from 'drizzle-orm';
import { type PasskeyChallengeRecord, type PasskeyRecord, type PasskeyStore } from '@nestjs/authentication';
import { passkeyChallenges, passkeys } from '../database/schema.js';
// ...
export class DrizzleAuthenticationStore
  implements SessionStore, RefreshTokenStore, MfaStore, MagicLinkStore, OidcStateStore, EmailTokenStore, PasskeyStore
{
  constructor(/* ... */) {
    storage.registerSource({
      // ...
      passkeys: this,
    });
  }

  async savePasskeyChallenge(record: PasskeyChallengeRecord): Promise<void> {
    await this.db.insert(passkeyChallenges).values(record);
    await this.trim(passkeyChallenges, record.createdAt);
  }

  async consumePasskeyChallenge(id: string): Promise<PasskeyChallengeRecord | undefined> {
    // DELETE ... RETURNING: of two answers to the same challenge, one gets the row.
    const [row] = await this.db.delete(passkeyChallenges).where(eq(passkeyChallenges.id, id)).returning();
    return row && withoutNulls(row);
  }

  async savePasskey(record: PasskeyRecord): Promise<void> {
    // The primary key rejects a credential id that is taken.
    await this.db.insert(passkeys).values(record);
  }

  async getPasskey(id: string): Promise<PasskeyRecord | undefined> {
    const [row] = await this.db.select().from(passkeys).where(eq(passkeys.id, id));
    return row && (withoutNulls(row) as PasskeyRecord);
  }

  async listUserPasskeys(userId: string): Promise<PasskeyRecord[]> {
    const rows = await this.db.select().from(passkeys).where(eq(passkeys.userId, userId)).orderBy(passkeys.createdAt);
    return rows.map((row) => withoutNulls(row) as PasskeyRecord);
  }

  async touchPasskey(id: string, counter: number, usedAt: Date): Promise<boolean> {
    // One conditional write: the counter must go up, or both be 0 (a synced passkey).
    const written = await this.db
      .update(passkeys)
      .set({ counter, lastUsedAt: usedAt })
      .where(and(eq(passkeys.id, id), counter === 0 ? eq(passkeys.counter, 0) : lt(passkeys.counter, counter)))
      .returning({ id: passkeys.id });
    return written.length > 0;
  }

  async deletePasskey(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(passkeys)
      .where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
      .returning({ id: passkeys.id });
    return deleted.length > 0;
  }
}
```

Tambahkan `typeof passkeyChallenges` ke tabel yang diterima `trim()`, sehingga challenge yang tidak dijawab akan dihapus seperti tautan yang kedaluwarsa. Dua dari method tersebut adalah yang mencegah passkey diputar ulang (replayed), dan masing-masing berupa satu pernyataan tunggal: `consumePasskeyChallenge()` menyerahkan challenge satu kali, dan `touchPasskey()` menulis penghitung hanya ketika nilainya naik, sehingga dari dua jawaban dengan penghitung 6 dan 5, yang lebih rendah akan kalah mana pun yang tiba lebih dulu. Dengan TypeORM, yang pertama adalah `DELETE ... RETURNING` seperti `consumeMagicLink()`, dan yang kedua adalah `update()` dengan kondisi yang sama pada `where`, sambil menghitung baris yang terpengaruh.

Suite kontrak hanya memeriksa kontrak `passkeys` ketika Anda mencantumkannya, sehingga store yang ditulis sebelum adanya passkey tetap lulus. Kembalikan store tersebut sebagai `passkeys` dari `emptyStore()`, tambahkan kedua tabel ke daftar yang di-truncate, dan sebutkan nama kontraknya:

```typescript
@@filename(test/drizzle-authentication.store.e2e-spec)
for (const c of authenticationStoreContract(() => emptyStore(db), { contracts: ['passkeys'], concurrent: true, maxPending: 3 })) {
  it(c.name, c.run);
}
```

#### Tambahkan sign-in dengan magic link

Magic link memungkinkan pelanggan masuk dari kotak masuk email mereka tanpa kata sandi. Package ini membuat dan memeriksa tautan tersebut; pengirimannya berada di tangan Anda, melalui `MagicLinkHandler`. Store mengirimkannya melalui email seperti tautan verifikasi, dengan template dan class email tersendiri:

```html
@@filename(src/mail/templates/magic-link.html)
<p><a href="{{ '{' }}{{ '{' }} url {{ '}' }}{{ '}' }}">Sign in to the store</a></p>
<p>The link works once, for 15 minutes. If you didn't ask for it, ignore this email.</p>
```

```typescript
@@filename(src/auth/magic-link.mailer)
import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticationRegistry, MagicLinkHandler, type MagicLink } from '@nestjs/authentication';
import { Mailer, type Mailable } from '@nestjs/mail';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class MagicLinkMail implements Mailable<MagicLink> {
  render({ url }: MagicLink) {
    return {
      subject: 'Your sign-in link',
      template: 'magic-link',
      context: { url },
    };
  }
}

@Injectable()
export class MagicLinkMailer extends MagicLinkHandler {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('magicLink', this);
  }

  async send(link: MagicLink) {
    await this.mailer.send(MagicLinkMail, { to: link.email, data: link });
  }

  // Runs when the link is used, which proves the address. The account returned
  // carries its stored `email`, and signs in only if the link went to that address.
  async resolveUser(email: string) {
    const user = await this.usersRepository.findByEmail(email);
    if (!user) {
      // Passwordless sign-up. Return null instead to refuse unknown addresses.
      return this.usersRepository.create(email, { emailVerified: true });
    }
    // A password account whose address nobody confirmed: whoever chose that
    // password may not own the address. Resetting the password proves both.
    if (!user.emailVerified) {
      throw new ForbiddenException('Sign in with your password, or reset it');
    }
    return user;
  }
}
```

Aktifkan magic link: handler di `AuthModule`, dan URL tujuan tautan di dalam opsi:

```typescript
@@filename(src/auth/auth.module)
providers: [
  // ...
  AccountLinker,
  MagicLinkMailer,
],
```

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    magicLink: { url: `${process.env.APP_URL}/sign-in/magic` },
  }),
}),
```

`MagicLinkService.create()` membuat token acak 256-bit yang berlaku selama 15 menit dan hanya dapat digunakan satu kali, lalu meneruskan tautan tersebut ke handler Anda. Ia menyimpan hash SHA-256 dari token yang digabungkan dengan secret yang hanya dimiliki oleh cookie transaksi browser ini (lihat di bawah), sehingga tautan yang dibaca dari log atau diteruskan tidak akan menemukan apa pun, bahkan dengan cookie palsu. Dengan `bindToBrowser: false`, ia hanya menyimpan hash dari token saja. Token ditambahkan ke URL sebagai parameter query `token`, dan kode Anda tidak pernah melihatnya selain melalui cara itu.

Arahkan tautan ke halaman di aplikasi web Anda, bukan ke API. Halaman tersebut membaca token dari URL-nya lalu mengirimkannya kembali dengan POST. Pemindai email dan pratinjau tautan mengikuti tautan di email dengan request GET, dan akan menghabiskan token sebelum pelanggan sempat mengekliknya. Halaman tersebut harus berada pada situs yang sama dengan API: meminta tautan akan menyetel cookie yang dikirim kembali oleh browser bersama token.

```typescript
@@filename(src/auth/magic-link.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { MagicLinkService, Public } from '@nestjs/authentication';
import { EmailDto } from './auth.dto.js';

@Public()
@Controller('auth/magic-link')
export class MagicLinkController {
  constructor(private readonly magicLinkService: MagicLinkService) {}

  @Post()
  @HttpCode(202)
  async request(@Body() body: EmailDto, @Body('redirectTo') redirectTo?: string) {
    await this.magicLinkService.create(body.email, { redirectTo });
  }

  // Called by the page the link opens, which POSTs the token from its URL.
  @Post('consume')
  @HttpCode(200)
  async consume(@Body('token') token: string) {
    // A link opened in another browser throws MagicLinkError, which the module
    // answers: a 401 telling the customer to open it where they asked for it.
    const result = await this.magicLinkService.consume(token);
    if (!result) {
      throw new UnauthorizedException('Invalid or expired link');
    }
    return { redirectTo: result.redirectTo ?? '/', mfaRequired: result.session.mfa === 'pending' };
  }
}
```

- Route permintaan menjawab dengan 202 terlepas dari apakah alamat tersebut memiliki akun atau tidak, dan akun baru dibuat hanya setelah tautan digunakan. Request yang dikirim dari halaman situs lain akan mendapat 403, seperti halnya proses masuk: halaman tersebut bisa saja menyetel cookie transaksi browser ini untuk tautan ke alamat pembuatnya, lalu membuat pelanggan membukanya (login CSRF).
- `consume()` menghanguskan token, memanggil `resolveUser()`, dan memasukkan pengguna melalui `SignInService`, yang menyetel cookie sehingga autentikasi dua faktor tetap berlaku. `resolveUser()` mengembalikan akun dengan `email` yang tersimpan, dan tautan memasukkan akun hanya jika alamat tersebut sama dengan alamat tujuan tautan, dibandingkan setelah di-trim, diubah ke huruf kecil, dan dalam format Unicode NFC. Pencarian yang mengabaikan aksen atau titik, seperti collation default MySQL, tidak dapat memberikan akun pelanggan lain ke satu kotak masuk: sebagai gantinya `consume()` mengembalikan `null`.
- Tautan hanya berfungsi di browser yang memintanya. `create()` menyetel cookie transaksi, `__Host-magic_link_tx`, dan `consume()` menolak token tanpanya sebelum mencari apa pun: ia melempar `MagicLinkError`, dan module menjawabnya dengan 401 yang memiliki `error` bernilai `not_this_browser` serta pesan yang memberi tahu pelanggan untuk membuka tautan terbaru di browser tempat mereka memintanya, atau meminta tautan baru di sini. Tanpa ini, siapa pun dapat meminta tautan untuk alamat mereka sendiri lalu membuat pelanggan membukanya, yang akan memasukkan browser pelanggan ke akun penyerang (login CSRF). Tautan yang ditolak tetap valid di browser yang memintanya, dan jawabannya tidak mengungkapkan apa pun tentang token, karena token buatan sendiri pun mendapat jawaban yang sama. Cookie menyimpan lima tautan terakhir yang diminta browser, sehingga pelanggan yang mengeklik "Resend" lalu membuka email pertama tetap dapat masuk; tautan yang lebih lama dari lima tersebut mendapat 401 yang sama. Jadi pelanggan yang meminta tautan di laptop lalu membuka email di ponsel akan diminta membukanya di laptop, atau meminta tautan baru di ponsel, yang kemudian akan berfungsi di sana; aplikasi yang lebih memilih tautan itu sendiri berfungsi di ponsel dapat menyetel `bindToBrowser: false` di opsi `magicLink`. Tautan yang tidak dikenal, sudah digunakan, kedaluwarsa, serta alamat yang ditolak handler akan mendapat satu jawaban generik dari controller: `consume()` mengembalikan `null` untuk semuanya, dan hanya event `magic-link-refused` yang menyatakan penyebabnya.
- Menggunakan tautan membuktikan kepemilikan alamat, sehingga akun yang dibuat melalui tautan langsung terverifikasi. Akun yang dibuat dengan kata sandi berbeda selama alamatnya belum terverifikasi: tautan membuktikan siapa pemilik alamat saat ini, bukan siapa yang memilih kata sandinya, sehingga handler menolaknya dengan 403 alih-alih menyerahkan akun yang sudah dibajak sebelumnya kepada pemiliknya. Setelah pemilik menggunakan [tautan verifikasi](/security/authentication#verifikasi-alamat-email), atau [mereset kata sandi](/security/authentication#atur-ulang-kata-sandi-yang-terlupa), magic link juga akan berfungsi untuk akun tersebut.
- `redirectTo` bertahan dalam perjalanan bolak-balik hanya jika berupa path relatif, seperti `/orders`.

Dengan schema Zod:

```typescript
@@filename(src/auth/magic-link.controller)
import { emailSchema, type EmailDto } from './auth.schemas.js';
// ...
@Post()
@HttpCode(202)
async request(@Body({ schema: emailSchema }) body: EmailDto, @Body('redirectTo') redirectTo?: string) {
  // ...
}
```

Daftarkan controller tersebut:

```typescript
@@filename(src/auth/auth.module)
controllers: [
  // ...
  OidcController,
  MagicLinkController,
],
```

#### Tambahkan kode masuk ke email magic-link

Sebuah tautan hanya membantu pelanggan yang dapat membukanya di perangkat tempat mereka memintanya. Kode singkat yang mereka ketikkan di layar tempat mereka memulai mencakup sisa kasus lainnya: email yang dibaca di ponsel untuk proses masuk yang dimulai di laptop, aplikasi seluler, dan API yang tidak memiliki halaman untuk membuka tautan. Dengan mengatur `code`, setiap email magic-link memuat keduanya:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    magicLink: { url: `${process.env.APP_URL}/sign-in/magic`, code: true },
  }),
}),
```

Method `send()` milik handler kini menerima kode bersama tautan. Berikan template tersendiri, dan pilih template berdasarkan ada tidaknya kode: alamat yang sudah memiliki tiga kode yang menunggu hanya akan menerima tautan saja (lihat di bawah).

```html
@@filename(src/mail/templates/magic-link-code.html)
<p>Your sign-in code is <strong>{{ '{' }}{{ '{' }} code {{ '}' }}{{ '}' }}</strong>.</p>
<p>Or <a href="{{ '{' }}{{ '{' }} url {{ '}' }}{{ '}' }}">sign in with this link</a>.</p>
<p>Both work once, for 15 minutes. If you didn't ask for them, ignore this email.</p>
```

```typescript
@@filename(src/auth/magic-link.mailer)
@Injectable()
export class MagicLinkMail implements Mailable<MagicLink> {
  render({ url, code }: MagicLink) {
    return {
      subject: code ? `${code} is your sign-in code` : 'Your sign-in link',
      template: code ? 'magic-link-code' : 'magic-link',
      context: { url, code },
    };
  }
}
```

Aplikasi web menampilkan kolom untuk kode setelah meminta email, lalu mengirim apa yang diketik pelanggan bersama alamat email yang digunakan untuk meminta:

```typescript
@@filename(src/auth/auth.dto)
export class SignInCodeDto {
  @IsEmail()
  email: string;

  @IsString()
  code: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
export const signInCodeSchema = z.object({ email: z.email(), code: z.string() });
export type SignInCodeDto = z.infer<typeof signInCodeSchema>;
```

```typescript
@@filename(src/auth/magic-link.controller)
// The code from the email, typed in the browser that asked for it.
@Post('code')
@HttpCode(200)
async code(@Body() body: SignInCodeDto) {
  const result = await this.magicLinkService.consumeCode(body.email, body.code);
  if (!result) {
    throw new UnauthorizedException('Invalid or expired code');
  }
  return { redirectTo: result.redirectTo ?? '/', mfaRequired: result.session.mfa === 'pending' };
}
```

`consumeCode()` menjawab seperti halnya `consume()`: sebuah sesi melalui `SignInService`, sehingga autentikasi dua faktor tetap berlaku, atau `null`, dengan event `magic-link-refused` yang menjelaskan alasannya. Perbedaannya berasal dari sifat kode yang singkat:

- **Satu email hanya untuk satu kali masuk.** Kode dan tautan saling menghabiskan satu sama lain: mana pun yang digunakan lebih dulu, yang lain berhenti berfungsi, dan kode serta tautan yang masuk pada saat bersamaan hanya akan masuk satu kali.
- **Satu kode menerima lima kali tebakan**, benar atau salah, dihitung sebelum masing-masing diperiksa, sehingga rentetan tebakan paralel hanya mendapat lima pemeriksaan dan tidak lebih. Setelah itu kode ditolak sebagai `locked`, sementara tautan pada email yang sama tetap berfungsi. Spasi dan tanda hubung pada input pelanggan diabaikan, dan sesuatu yang tidak mungkin berupa kode tidak dihitung.
- **Satu alamat memiliki paling banyak tiga kode yang menunggu.** Setiap kode baru berarti lima tebakan tambahan, sehingga melewati tiga, `create()` hanya mengirim tautan saja hingga sebuah kode kedaluwarsa atau digunakan untuk masuk. Kode yang tebakannya telah habis tetap menempati slotnya hingga kedaluwarsa. Dengan nilai bawaan, itu berarti 15 tebakan terhadap kode enam digit per 15 menit untuk satu alamat. `code` juga menerima sebuah objek, `{{ '{' }} length, maxAttempts, maxPerEmail {{ '}' }}`, untuk mengubah ketiga angka tersebut.
- **Kode hanya berfungsi di browser yang memintanya**, sama seperti tautannya: `consumeCode()` membaca cookie transaksi yang sama, dan tanpanya melempar `MagicLinkError` yang dijawab oleh module dengan `not_this_browser`. Hal ini menghentikan kode yang dilihat orang lain dari belakang bahu pelanggan atau yang dibujuk untuk dibacakan. Hal ini tidak menghentikan tebakan: siapa pun dapat meminta kode untuk alamat orang lain dan menebak dari browser mereka sendiri, dan itulah fungsi kedua batasan di atas.
- **Throttler menambahkan batasannya sendiri.** Dengan [Batasi laju masuk](/security/authentication#batasi-laju-rate-limit-proses-masuk) aktif, route permintaan menerima 3 request per 15 menit untuk satu alamat dari satu alamat IP, dan route yang memeriksa kode berada di bawah batasan `account`, seperti setiap route yang body-nya mencantumkan `email`: 5 request per 15 menit. Itu memperlambat satu klien. Dua batasan milik package tetap berlaku apa pun alamat IP-nya. Dari banyak alamat IP, seseorang masih dapat membuat alamat pelanggan tertahan pada tiga kode yang menunggu, dan email pelanggan tersebut kemudian hanya memuat tautan saja.

Aplikasi seluler tidak memiliki sesi cookie untuk memasukkan pelanggan. Sebagai gantinya, aplikasi menukarkan kode dengan token, dan mengirimkan faktor kedua dalam request yang sama:

```typescript
@@filename(src/auth/auth.dto)
export class CodeTokenRequestDto extends SignInCodeDto {
  @IsOptional()
  @IsString()
  totp?: string;

  @IsOptional()
  @IsString()
  recoveryCode?: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
export const codeTokenRequestSchema = signInCodeSchema.extend({
  totp: z.string().optional(),
  recoveryCode: z.string().optional(),
});
export type CodeTokenRequestDto = z.infer<typeof codeTokenRequestSchema>;
```

```typescript
@@filename(src/auth/tokens.controller)
import { MagicLinkService, TokenService } from '@nestjs/authentication';
// ...
constructor(
  // ...
  private readonly magicLinkService: MagicLinkService,
) {}

// The mobile app: the code from the email, and the customer's second factor if they have one.
@Post('code')
@HttpCode(200)
async code(@Body() body: CodeTokenRequestDto) {
  const tokens = await this.magicLinkService.exchangeCode(body.email, body.code, {
    secondFactor: { code: body.totp, recoveryCode: body.recoveryCode },
  });
  if (!tokens) {
    throw new UnauthorizedException('Invalid or expired code');
  }
  return tokens;
}
```

- `exchangeCode()` adalah `TokenService.issue()` dengan kode dari email sebagai faktor pertama, dan `email-code` sebagai `method` dari event `sign-in`. Bagi pelanggan dengan authenticator, request tanpa `totp` mendapatkan 401 yang sama dengan `mfa_required` seperti pada [route kata sandi](/security/authentication#tambahkan-autentikasi-dua-faktor), dan aplikasi meminta kode dari authenticator lalu mengirim ulang request tersebut.
- **Kode dari email hanya dihabiskan ketika token diterbitkan**, sehingga tetap berlaku untuk request kedua tersebut. Namun, setiap request dihitung sebagai salah satu dari lima tebakannya, termasuk request yang hanya kekurangan faktor kedua.
- **Aplikasi mengirimkan kembali cookie transaksi**, yang ditetapkan oleh route permintaan saat aplikasi meminta email. Klien HTTP yang menyimpan cookie melakukan ini secara otomatis; klien yang tidak menyimpannya dapat mengirimkan nilai `Set-Cookie` yang diterimanya sebagai header `Cookie`. Aplikasi yang kliennya tidak dapat melakukan keduanya menetapkan `bindToBrowser: false`, yang juga memungkinkan tautan dibuka di perangkat lain.

Kode berada di memori hingga memiliki store, dikelola oleh kontrak `magicLinkCodes`, yang hanya dibutuhkan oleh aplikasi yang menetapkan `code`. Setelah Anda [menyimpan sesi dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda), tambahkan sebuah tabel:

```typescript
@@filename(src/database/schema)
// The codes emailed with magic links: found by `key`, capped per `email`.
export const magicLinkCodes = pgTable(
  'magic_link_codes',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    hash: text('hash').notNull(),
    linkId: text('link_id').notNull(),
    email: text('email').notNull(),
    attempts: integer('attempts').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [
    index('magic_link_codes_key_idx').on(table.key),
    index('magic_link_codes_email_idx').on(table.email),
    index('magic_link_codes_expires_at_idx').on(table.expiresAt),
  ],
);
```

Kemudian implementasikan `MagicLinkCodeStore` di dalam store, dan daftarkan sebagai `magicLinkCodes` di samping kontrak lainnya:

```typescript
@@filename(src/auth/drizzle-authentication.store)
import { type MagicLinkCodeRecord, type MagicLinkCodeStore } from '@nestjs/authentication';
import { magicLinkCodes } from '../database/schema.js';
// ...
async saveMagicLinkCode(record: MagicLinkCodeRecord, maxPerEmail: number): Promise<boolean> {
  // Insert, then count, each committed on its own (no transaction): every code counts itself
  // and all those saved before it, so parallel requests can't all slip under the cap.
  await this.db.insert(magicLinkCodes).values(record);
  await this.trim(magicLinkCodes, record.createdAt);
  const [{ count }] = await this.db
    .select({ count: sql<number>`count(*)::int` })
    .from(magicLinkCodes)
    .where(eq(magicLinkCodes.email, record.email));
  if (count <= maxPerEmail) return true;
  await this.db.delete(magicLinkCodes).where(eq(magicLinkCodes.id, record.id));
  return false;
}

attemptMagicLinkCodes(key: string): Promise<MagicLinkCodeRecord[]> {
  // UPDATE ... RETURNING: each of several parallel guesses gets its own count.
  return this.db
    .update(magicLinkCodes)
    .set({ attempts: sql`${magicLinkCodes.attempts} + 1` })
    .where(eq(magicLinkCodes.key, key))
    .returning();
}

async deleteMagicLinkCode(id: string): Promise<void> {
  await this.db.delete(magicLinkCodes).where(eq(magicLinkCodes.id, id));
}
```

Tambahkan `typeof magicLinkCodes` ke tabel yang diterima `trim()`. Dua method pertama adalah yang mencegah kode singkat ditebak. `saveMagicLinkCode()` menyisipkan data sebelum menghitung, sebagaimana `recordMfaFailure()`, dan `attemptMagicLinkCodes()` menambahkan jumlah tebakan langsung di pernyataan yang mengembalikan kode, bukan operasi baca yang diikuti operasi tulis. Dengan TypeORM, method pertama berupa `insert()`, `countBy()`, dan `delete()` secara terpisah, sedangkan method kedua berupa `update()` di query builder dengan `set({{ '{' }} attempts: () => 'attempts + 1' {{ '}' }})` dan `returning('*')`.

Store menyimpan hash dari setiap kode, yang dibuat menggunakan secret dari cookie transaksi browser, sehingga tabel itu sendiri tidak memberikan enam digit yang bisa diperiksa oleh siapa pun. Dengan `bindToBrowser: false` tidak ada secret seperti itu, dan siapa pun yang membaca tabel dapat memecahkan kode sebelum kedaluwarsa.

Rangkaian pengujian kontrak hanya memeriksa kontrak `magicLinkCodes` ketika Anda mencantumkannya. Kembalikan store sebagai `magicLinkCodes` dari `emptyStore()`, tambahkan tabel tersebut ke daftar yang dikosongkan, dan sebutkan nama kontraknya:

```typescript
@@filename(test/drizzle-authentication.store.e2e-spec)
for (const c of authenticationStoreContract(() => emptyStore(db), { contracts: ['magicLinkCodes'], concurrent: true, maxPending: 3 })) {
  it(c.name, c.run);
}
```

#### Serahkan magic link ke aplikasi seluler

Pelanggan aplikasi seluler yang mengetuk tautan di email akan diarahkan ke browser, bukan ke dalam aplikasi, dan cookie sesi browser tidak berguna bagi aplikasi tersebut. Handoff mengembalikan proses masuk ke aplikasi, dengan cara aplikasi native masuk menggunakan OAuth (RFC 8252), beserta PKCE:

1. Aplikasi membuat `code_verifier` acak, menyimpannya, dan meminta tautan dengan URL callback serta hash SHA-256 dari verifier tersebut sebagai challenge.
2. Tautan membuka halaman web seperti sebelumnya. Halaman tersebut mengirim apa yang dibawa oleh tautan, dan API menjawab dengan tujuan pengalihan browser: URL callback aplikasi, disertai kode sekali pakai.
3. Aplikasi menukarkan kode, verifier-nya, dan faktor kedua pelanggan untuk mendapatkan token.

Aktifkan dengan URL callback klien Anda. Fitur ini memerlukan `accessToken`, yang telah dikonfigurasi pada bagian [Terbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile):

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    handoff: {
      // An https link the app has claimed (a universal link, an app link).
      redirectUris: ['https://app.example.com/signed-in'],
    },
  }),
}),
```

Route permintaan meneruskan apa yang dikirim aplikasi, dan route kedua melayani halaman tersebut:

```typescript
@@filename(src/auth/magic-link.controller)
import { MagicLinkService, Public, type HandoffRequest } from '@nestjs/authentication';
// ...
@Post()
@HttpCode(202)
async request(
  @Body() body: EmailDto,
  @Body('redirectTo') redirectTo?: string,
  // From the mobile app: { redirectUri, codeChallenge, state }.
  @Body('handoff') handoff?: HandoffRequest,
) {
  await this.magicLinkService.create(body.email, { redirectTo, handoff });
}

// Called by the page that a link made for the app opens, with what the link's URL carries.
@Post('hand-off')
@HttpCode(200)
async handOff(@Body('token') token: string, @Body('handoff') handoff: HandoffRequest) {
  const result = await this.magicLinkService.handOff(token, handoff);
  if (!result) {
    throw new UnauthorizedException('Invalid or expired link');
  }
  return { redirectTo: result.redirectUri };
}
```

Tautan yang dibuat untuk aplikasi memiliki tiga parameter query tambahan selain `token`: `redirect_uri`, `code_challenge`, dan jika dikirim oleh aplikasi, `state`. Halaman tersebut membedakan kedua jenis tautan dari parameter tersebut, dan mengirimkannya kembali persis seperti yang ditemukan:

```typescript
@@filename(magic)
const params = new URLSearchParams(location.search);
const token = params.get('token');
const redirectUri = params.get('redirect_uri');

if (redirectUri) {
  // A link the mobile app asked for: hand the sign-in back to it.
  const handoff = {
    redirectUri,
    codeChallenge: params.get('code_challenge'),
    state: params.get('state') ?? undefined,
  };
  const { redirectTo } = await post('/auth/magic-link/hand-off', { token, handoff });
  location.href = redirectTo;
} else {
  const { redirectTo } = await post('/auth/magic-link/consume', { token });
  location.href = redirectTo;
}
```

Aplikasi dibuka dengan `?code=...&state=...`, lalu menukarkan kode tersebut:

```typescript
@@filename(src/auth/auth.dto)
export class HandoffTokenRequestDto {
  @IsString()
  code: string;

  @IsString()
  codeVerifier: string;

  @IsOptional()
  @IsString()
  totp?: string;

  @IsOptional()
  @IsString()
  recoveryCode?: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
export const handoffTokenRequestSchema = z.object({
  code: z.string(),
  codeVerifier: z.string(),
  totp: z.string().optional(),
  recoveryCode: z.string().optional(),
});
export type HandoffTokenRequestDto = z.infer<typeof handoffTokenRequestSchema>;
```

```typescript
@@filename(src/auth/tokens.controller)
import { HandoffService, TokenService } from '@nestjs/authentication';
// ...
constructor(
  // ...
  private readonly handoffService: HandoffService,
) {}

// The mobile app: the code it was opened with, the verifier it kept, and the second factor.
@Post('handoff')
@HttpCode(200)
async handoff(@Body() body: HandoffTokenRequestDto) {
  const tokens = await this.handoffService.exchange(body.code, body.codeVerifier, {
    secondFactor: { code: body.totp, recoveryCode: body.recoveryCode },
  });
  if (!tokens) {
    throw new UnauthorizedException('Invalid or expired code');
  }
  return tokens;
}
```

Di sisi aplikasi, verifier berupa 32 byte acak dalam format base64url, dan challenge adalah hash SHA-256 base64url dari teks tersebut. API tidak menerima jenis challenge lainnya:

```typescript
const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const codeVerifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
const codeChallenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier)));

await post('/auth/magic-link', {
  email,
  handoff: { redirectUri: 'https://app.example.com/signed-in', codeChallenge, state },
});
```

- **URL callback harus terdaftar secara persis.** `redirectUri` yang bukan merupakan salah satu dari `handoff.redirectUris`, karakter demi karakter, akan mendapat 400 saat aplikasi meminta dan sekali lagi saat halaman mengirim, sebelum tautan tersebut diperiksa. Tidak ada prefix atau wildcard, dan port turut diperhitungkan, sehingga alat baris perintah (CLI) mendengarkan pada port tetap.
- **Tautan yang dibuat untuk aplikasi tidak dapat menjadi sesi cookie, begitu pula sebaliknya.** Tautan disimpan di bawah token-nya bersama URL callback, challenge, dan state, sehingga `handOff()` hanya menemukannya dengan nilai yang diminta aplikasi, dan `consume()` tidak pernah menemukannya. Sebuah halaman tidak dapat mengirim kode ke tempat lain, dan memanggil salah satu yang keliru tidak akan menghabiskan apa pun.
- **Tautan semacam itu dapat dibuka di browser mana pun.** Tautan tidak menetapkan cookie transaksi: email dibuka di mana pun pelanggan membacanya, dan verifier aplikasi adalah yang mengikat proses masuk ke aplikasi yang memintanya.
- **Kode tidak bernilai apa pun tanpa verifier.** `exchange()` melakukan hash terhadap verifier dan membandingkannya dengan challenge yang digunakan saat proses masuk dimulai. Kode yang diajukan dengan verifier lain akan hangus, karena siapa pun yang mengirimkannya bukanlah aplikasi yang dituju, dan kode yang diajukan beberapa kali secara bersamaan hanya menerbitkan token satu kali.
- **Faktor kedua dikirim dalam request yang sama.** Bagi pelanggan dengan authenticator, penukaran tanpa `totp` mendapatkan 401 dengan `mfa_required`, dan kode yang sama tetap dapat digunakan kembali bersama kode authenticator tersebut. Sebuah kode berlaku selama 5 menit (`handoff.ttl`), cukup lama untuk mengetikkannya.
- **Tidak ada yang masuk sebelum penukaran.** `handOff()` tidak membuat sesi dan tidak menetapkan cookie. Event `sign-in` berasal dari `exchange()`, dengan `magic-link` sebagai `method`-nya, dan penukaran yang ditolak menghasilkan event `handoff-refused` dengan alasan `unknown`, `expired`, atau `verifier`.

PKCE melindungi proses masuk yang dimulai oleh aplikasi itu sendiri. Ia tidak membantu ketika orang lain yang meminta tautan: siapa pun yang meminta tautan ke alamat pelanggan memegang verifier tersebut, dan jika pelanggan membuka tautan itu, URL callback semata yang menentukan siapa yang menerima kode. Jadi apa yang Anda daftarkan di `redirectUris` sangat penting. Tautan `https:` yang telah diklaim oleh aplikasi Anda hanya menjangkau aplikasi Anda. Skema milik Anda sendiri, seperti `com.example.app:/signed-in`, dapat didaftarkan oleh aplikasi mana pun di perangkat, dan alamat loopback, seperti `http://127.0.0.1:8123/callback` untuk alat baris perintah, dijawab oleh proses mana pun yang mendengarkan di sana. Keduanya diterima; `http:` biasa di tempat lain, fragment, dan skema seperti `javascript:` akan gagal saat startup.

Dengan [`magicLink.code`](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link) yang juga ditetapkan, email yang sama memuat sebuah kode, dan pelanggan yang lebih memilih mengetikkannya ke dalam aplikasi dapat melakukannya: tautan dan kode tetap saling menghabiskan satu sama lain.

`HandoffService` tidak terikat pada magic link. `start(userId, handoff)` membuat kode untuk pengguna yang faktor pertamanya telah Anda periksa sendiri, seperti kata sandi yang dimasukkan di halaman dalam browser sistem, dan mengembalikan URL callback untuk tujuan pengalihan browser. `check(handoff)` memvalidasi apa yang dikirim klien sebelum Anda memulai.

Kode handoff berada di memori hingga memiliki store, dikelola oleh kontrak `handoffs`, yang hanya dibutuhkan oleh aplikasi yang mengonfigurasi `handoff`. Setelah Anda [menyimpan sesi dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda), tambahkan sebuah tabel:

```typescript
@@filename(src/database/schema)
// Sign-ins being handed to a token client, by the SHA-256 of the code.
export const handoffs = pgTable(
  'handoffs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    method: text('method'),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [index('handoffs_expires_at_idx').on(table.expiresAt)],
);
```

Kemudian implementasikan `HandoffStore` di dalam store, dan daftarkan sebagai `handoffs` di samping kontrak lainnya:

```typescript
@@filename(src/auth/drizzle-authentication.store)
import { type HandoffRecord, type HandoffStore } from '@nestjs/authentication';
import { handoffs } from '../database/schema.js';
// ...
async saveHandoff(record: HandoffRecord): Promise<void> {
  await this.db.insert(handoffs).values(record);
  await this.trim(handoffs, record.createdAt);
}

// Reads without taking: an exchange that lacks its second factor leaves the code for the next request.
async getHandoff(id: string): Promise<HandoffRecord | undefined> {
  const [row] = await this.db.select().from(handoffs).where(eq(handoffs.id, id));
  return row && withoutNulls(row);
}

async consumeHandoff(id: string): Promise<HandoffRecord | undefined> {
  // DELETE ... RETURNING: of two requests with the same code, one gets the row.
  const [row] = await this.db.delete(handoffs).where(eq(handoffs.id, id)).returning();
  return row && withoutNulls(row);
}
```

Tambahkan `typeof handoffs` ke tabel yang diterima `trim()`. Dengan TypeORM, ketiga method tersebut berupa `insert()`, `findOneBy()`, dan `DELETE ... RETURNING` yang sama seperti `consumeMagicLink()`. Rangkaian pengujian kontrak hanya memeriksa kontrak `handoffs` ketika Anda mencantumkannya, seperti `magicLinkCodes`: kembalikan store sebagai `handoffs` dari `emptyStore()`, tambahkan tabel tersebut ke daftar yang dikosongkan, dan sebutkan nama kontraknya.

#### Tambahkan kode ke email reset kata sandi

Tautan reset memiliki celah yang sama dengan magic link: email dibaca di ponsel sementara pelanggan menunggu di laptop, atau aplikasi seluler tidak memiliki halaman untuk membuka tautan tersebut. Dengan `code` diatur, setiap email reset juga membawa kode pendek yang diketik pelanggan di tempat mereka meminta reset, bersama dengan kata sandi baru:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    // ...
    passwordReset: { url: `${process.env.APP_URL}/reset-password`, code: true },
  }),
}),
```

Method `send()` milik handler sekarang menerima kode beserta tautan. Seperti pada kode masuk, pilih template berdasarkan ada tidaknya kode tersebut: alamat yang sudah memiliki tiga kode reset menunggu hanya akan menerima tautannya saja.

```html
@@filename(src/mail/templates/password-reset-code.html)
<p>Your password reset code is <strong>{{ '{' }}{{ '{' }} code {{ '}' }}{{ '}' }}</strong>.</p>
<p>Or <a href="{{ '{' }}{{ '{' }} url {{ '}' }}{{ '}' }}">choose a new password with this link</a>.</p>
<p>One of them works, once, within an hour. If it wasn't you, ignore this email: your password stays as it is.</p>
```

```typescript
@@filename(src/auth/password-reset.mailer)
@Injectable()
export class PasswordResetMail implements Mailable<PasswordResetLink> {
  render({ url, code }: PasswordResetLink) {
    return {
      subject: code ? `${code} is your password reset code` : 'Reset your password',
      template: code ? 'password-reset-code' : 'password-reset',
      context: { url, code },
    };
  }
}
```

Route ini menerima alamat yang digunakan pelanggan saat meminta reset, kode, dan kata sandi baru, sesuai dengan aturan pendaftaran:

```typescript
@@filename(src/auth/auth.dto)
export class ResetPasswordWithCodeDto extends EmailDto {
  @IsString()
  code: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
export const resetPasswordWithCodeSchema = emailSchema.extend({
  code: z.string(),
  password: z.string().min(12).max(128),
});
export type ResetPasswordWithCodeDto = z.infer<typeof resetPasswordWithCodeSchema>;
```

```typescript
@@filename(src/auth/password-reset.controller)
// The code from the email, typed in the browser that asked for it, and the new password.
@Post('reset/code')
@HttpCode(200)
async resetWithCode(@Body() body: ResetPasswordWithCodeDto) {
  const result = await this.passwordResetService.resetWithCode(body.email, body.code, body.password, { signIn: true });
  if (!result) {
    throw new BadRequestException('Invalid or expired code');
  }
  return { mfaRequired: result.signedIn?.session.mfa === 'pending' };
}
```

`resetWithCode()` melakukan semua yang dilakukan [`reset()`](/security/authentication#atur-ulang-kata-sandi-yang-terlupa) setelah mendapatkan kode yang benar: mengakhiri sesi dan refresh token akun, membatalkan tautan reset lainnya, dan menandai alamat tersebut telah terverifikasi. Untuk kode yang ditolak, method ini mengembalikan `null` dengan event `password-reset-refused` yang menjelaskan alasannya. Kode pada route `forgot` tetap sama seperti sebelumnya.

- **Satu email hanya mereset satu kali.** Kode dan tautan saling menghabiskan satu sama lain. Ketika suatu langkah gagal sebelum kata sandi baru disimpan, seperti `validateNewPassword()` pada handler Anda yang menolak kata sandi tersebut, keduanya dapat digunakan kembali dan tebakan tidak dihitung.
- **Batasannya sama dengan [kode masuk](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link)**: lima tebakan per kode, dan tiga kode menunggu per alamat, dihitung terpisah dari kode masuknya. Masa berlaku kode reset sama dengan tautannya, sehingga dengan pengaturan default terdapat 15 tebakan untuk kode enam digit per jam bagi satu alamat. `code` menerima objek yang sama, `{{ '{' }} length, maxAttempts, maxPerEmail {{ '}' }}`.
- **Kode hanya berfungsi di browser yang memintanya.** `request()` mengatur cookie transaksi, `__Host-password_reset_tx`, untuk setiap alamat, sehingga cookie tersebut tidak mengungkap siapa yang memiliki akun. Tanpa cookie tersebut, `resetWithCode()` melempar `PasswordResetError`, yang dijawab oleh module dengan 401 dan `not_this_browser`. Tautannya tidak terikat dan tetap dapat dibuka di mana saja. `bindToBrowser: false` memungkinkan kode juga berfungsi di perangkat mana pun.
- **`forgot` sekarang menolak origin lain.** Selama kode terikat ke browser, `request()` menjawab 403 untuk request dari origin yang bukan milik API sendiri maupun yang tidak ada di `session.trustedOrigins`, apa pun alamatnya, sehingga halaman situs lain tidak dapat mengisi cookie pelanggan dengan reset miliknya sendiri.
- **Orang lain dapat menghabiskan kode suatu alamat.** Meminta reset untuk alamat pelanggan dari browser lain membuatnya tetap pada tiga kode menunggu, dan email pelanggan kemudian hanya membawa tautannya saja, yang tetap berfungsi.

Aplikasi seluler meminta email melalui route `forgot` yang sama, dan mengirimkan kembali cookie transaksi bersama kodenya, seperti yang dilakukannya untuk [kode masuk](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link). Aplikasi tersebut tidak memerlukan cookie sesi, jadi berikan route tersendiri yang mengecualikan `signIn`, dan arahkan untuk [meminta token](/security/authentication#menerbitkan-token-ke-aplikasi-mobile) dengan kata sandi baru.

Di luar handler HTTP, seperti di gateway WebSocket atau job dalam antrean, `request()` tidak memiliki response untuk mengatur cookie: ia mencatat peringatan, dan email hanya membawa tautannya saja. Atur `bindToBrowser: false` jika di sanalah proses reset Anda dimulai.

Kode reset disimpan dengan kontrak `magicLinkCodes` yang sama seperti kode masuk, dengan `purpose` diatur ke `password-reset`. Jika store Anda belum mengimplementasikannya, tambahkan [tabel dan ketiga method](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link) terlebih dahulu. Kemudian tambahkan kolom `purpose` yang nullable ke tabel tersebut, dan buat migration-nya:

```typescript
@@filename(src/database/schema)
export const magicLinkCodes = pgTable(
  'magic_link_codes',
  {
    // ...
    // NULL for a sign-in code.
    purpose: text('purpose', { enum: ['password-reset'] }),
  },
  (table) => [
    index('magic_link_codes_key_idx').on(table.key),
    // Replaces magic_link_codes_email_idx.
    index('magic_link_codes_email_purpose_idx').on(table.email, table.purpose),
    index('magic_link_codes_expires_at_idx').on(table.expiresAt),
  ],
);
```

Di dalam store, hitung kode untuk satu purpose saja, dan kecualikan nilai NULL dari record:

```typescript
@@filename(src/auth/drizzle-authentication.store)
async saveMagicLinkCode(record: MagicLinkCodeRecord, maxPerEmail: number): Promise<boolean> {
  await this.db.insert(magicLinkCodes).values(record);
  await this.trim(magicLinkCodes, record.createdAt);
  // A sign-in code has no purpose, and `= NULL` matches nothing.
  const samePurpose = record.purpose ? eq(magicLinkCodes.purpose, record.purpose) : isNull(magicLinkCodes.purpose);
  const [{ count }] = await this.db
    .select({ count: sql<number>`count(*)::int` })
    .from(magicLinkCodes)
    .where(and(eq(magicLinkCodes.email, record.email), samePurpose));
  if (count <= maxPerEmail) return true;
  await this.db.delete(magicLinkCodes).where(eq(magicLinkCodes.id, record.id));
  return false;
}

async attemptMagicLinkCodes(key: string): Promise<MagicLinkCodeRecord[]> {
  const rows = await this.db
    .update(magicLinkCodes)
    .set({ attempts: sql`${magicLinkCodes.attempts} + 1` })
    .where(eq(magicLinkCodes.key, key))
    .returning();
  return rows.map(withoutNulls);
}
```

Dengan TypeORM, hitung dengan `purpose: record.purpose ?? IsNull()`: kondisi `undefined` akan melempar error secara default, dan menghitung semua kode milik alamat tersebut apabila TypeORM diatur untuk mengabaikannya. Kecualikan juga `purpose` yang bernilai null dari record di sana. Store yang tidak menyimpan `purpose` tetap berfungsi, dan kedua jenis kode tersebut tidak saling diterima satu sama lain, tetapi kode masuk dan kode reset untuk suatu alamat kemudian akan berbagi satu batas.

`codePurposes: true` menambahkan kasus uji untuk hal tersebut ke contract suite:

```typescript
@@filename(test/drizzle-authentication.store.e2e-spec)
for (const c of authenticationStoreContract(() => emptyStore(db), { contracts: ['magicLinkCodes'], codePurposes: true, concurrent: true, maxPending: 3 })) {
  it(c.name, c.run);
}
```

#### Izinkan pelanggan mengelola sesi mereka

Sesi disimpan di server, sehingga pelanggan dapat melihat di mana saja mereka masuk dan mengakhiri salah satu sesi tersebut. Untuk membedakan sesi-sesi tersebut, catat browser tempat masing-masing sesi berada. `session.metadata` dijalankan setiap kali pelanggan masuk, baik dengan kata sandi, Google, maupun magic link, dan nilai yang dikembalikannya disimpan bersama sesi baru tersebut:

```typescript
@@filename(src/app.module)
AuthenticationModule.forRootAsync({
  useFactory: () => ({
    session: {
      absoluteTtl: '14d', // signed out after 14 days, however active
      idleTtl: '3d', // or after 3 days without a request
      // Stored with every new session, whichever way the customer signed in.
      metadata: (request) => ({ userAgent: request.headers['user-agent'] }),
    },
    // ...
  }),
}),
```

Kemudian tampilkan daftar sesi, dan akhiri sesi tersebut:

```typescript
@@filename(src/auth/sessions.controller)
import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, UnauthorizedException } from '@nestjs/common';
import {
  CurrentSession,
  CurrentUser,
  Public,
  SessionService,
  SignInService,
  type SessionRecord,
} from '@nestjs/authentication';

@Controller('auth')
export class SessionsController {
  constructor(
    private readonly sessionService: SessionService,
    private readonly signInService: SignInService,
  ) {}

  @Get('sessions')
  async list(@CurrentUser('id') userId: string, @CurrentSession() current: SessionRecord) {
    const sessions = await this.sessionService.list(userId);
    return sessions.map(({ id, createdAt, lastActiveAt, metadata }) => ({
      id,
      createdAt,
      lastActiveAt,
      userAgent: metadata?.userAgent ?? null,
      current: id === current.id,
    }));
  }

  // revoke() only ends a session of this user: another customer's id is a 404.
  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@CurrentUser('id') userId: string, @Param('id') id: string) {
    if (!(await this.sessionService.revoke(id, { userId }))) {
      throw new NotFoundException();
    }
  }

  // Public, so that a session still waiting for its second factor can sign
  // out too. signOut() ends the session in this browser's cookie.
  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut() {
    if (!(await this.signInService.signOut())) {
      throw new UnauthorizedException(); // no session cookie, e.g. a bearer token
    }
  }

  @Post('sign-out-everywhere')
  @HttpCode(204)
  async signOutEverywhere(@CurrentUser('id') userId: string) {
    await this.signInService.signOutEverywhere(userId);
  }
}
```

- ID sesi adalah hash SHA-256 dari token cookie. Menampilkannya kepada pemiliknya aman, karena cookie tidak dapat diturunkan dari hash tersebut. `revoke()` menerima pengguna beserta id-nya, dan hanya mengakhiri sesi yang menjadi milik pengguna tersebut, sehingga id dari URL tidak dapat mengakhiri sesi pelanggan lain.
- `sign-out` menggunakan `@Public()`, seperti `verify` pada [autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor), sehingga pelanggan yang belum pernah menyelesaikan faktor kedua tetap dapat keluar. `signOut()` mengakhiri sesi pada cookie browser ini dan menghapus cookie tersebut. Method ini mengembalikan `false` ketika tidak ada sesi, dan route akan menjawab 401: bearer token di sini tidak mengeluarkan sesi apa pun.
- `signOutEverywhere()` mengakhiri setiap sesi dan, ketika aplikasi menerbitkannya, setiap refresh token milik pengguna, serta menghapus cookie browser ini. Access token yang sudah diterbitkan tetap berlaku hingga kedaluwarsa, itulah sebabnya masa berlakunya hanya 15 menit.

Aplikasi seluler keluar dari satu perangkat dengan mencabut refresh token-nya. Tambahkan route ke `TokensController`. `TokenService.revoke()` mengakhiri seluruh keluarga token tersebut: token itu sendiri, pendahulunya, dan penerusnya:

```typescript
@@filename(src/auth/tokens.controller)
// Signs the mobile app out on this device. Unknown tokens get the same
// answer, as in RFC 7009.
@Post('revoke')
@HttpCode(204)
async revoke(@Body('refreshToken') refreshToken: string) {
  await this.tokenService.revoke(refreshToken);
}
```

Daftarkan controller tersebut. Ini adalah module yang sudah selesai, lengkap dengan semua provider kredensial dan handler dari tutorial ini:

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AccountLinker } from './account-linker.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { EmailVerificationController } from './email-verification.controller.js';
import { EmailVerificationMailer } from './email-verification.mailer.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { MagicLinkController } from './magic-link.controller.js';
import { MagicLinkMailer } from './magic-link.mailer.js';
import { MfaController } from './mfa.controller.js';
import { OidcController } from './oidc.controller.js';
import { PasswordResetController } from './password-reset.controller.js';
import { PasswordResetMailer } from './password-reset.mailer.js';
import { SessionAuth } from './session-auth.provider.js';
import { SessionsController } from './sessions.controller.js';
import { TokensController } from './tokens.controller.js';

@Module({
  imports: [UsersModule],
  controllers: [
    AuthController,
    EmailVerificationController,
    PasswordResetController,
    TokensController,
    MfaController,
    OidcController,
    MagicLinkController,
    SessionsController,
  ],
  providers: [
    SessionAuth,
    JwtAuth,
    CredentialsService,
    EmailVerificationMailer,
    PasswordResetMailer,
    AccountLinker,
    MagicLinkMailer,
  ],
})
export class AuthModule {}
```

Putar ulang sesi setiap kali hak akses berubah, misalnya setelah perubahan kata sandi atau ketika pelanggan menjadi staf: `SignInService.rotateSession()` memberikan id baru kepada sesi browser ini dan mengatur cookie baru; `completeMfa()` sudah melakukan hal ini. Method ini mengembalikan `null` dan tidak mengatur cookie ketika browser tidak memiliki sesi atau kehilangannya sementara itu: keluar dari semua perangkat, reset kata sandi, atau request lain yang memutarnya lebih dulu. Sesi baru mempertahankan metadata dari sesi lama. `rotateSession({{ '{' }} metadata {{ '}' }})` menyimpan `metadata` sebagai gantinya, misalnya versi kredensial yang diperiksa oleh `validate()`. Lakukan spread pada `metadata` sesi saat ini, dari `@CurrentSession()`, ke dalamnya untuk mempertahankan sisanya, seperti user agent.

#### Batasi laju (rate-limit) proses masuk

`@nestjs/authentication` tidak membatasi laju request. Itu adalah tugas `@nestjs/throttler`, sebuah package terpisah:

```bash
$ npm i --save @nestjs/throttler
```

Batasan per alamat IP saja terlalu kasar untuk proses masuk. Pelanggan di balik alamat jaringan yang sama membaginya, sehingga batasnya tidak bisa cukup rendah untuk menghentikan satu klien menebak satu akun. Gunakan dua [definisi throttler](/security/rate-limiting#beberapa-definisi-throttler); setiap request dihitung terhadap keduanya. `default` menghitung per alamat IP pada setiap route. `account` menghitung per email dan alamat IP di mana pun body request menyebutkan suatu akun:

```typescript
@@filename(src/auth/account-email)
/** The address the request body names, trimmed, lowercased and in Unicode NFC, or `''`. */
export function accountEmail(req: { body?: { email?: unknown } }): string {
  const email = req.body?.email;
  return typeof email === 'string' ? email.trim().normalize('NFC').toLowerCase() : '';
}
```

Daftarkan `ThrottlerModule` dengan kedua definisi tersebut, dan `ThrottlerGuard` sebagai guard global:

```typescript
@@filename(src/app.module)
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { accountEmail } from './auth/account-email.js';
// ...

@Module({
  imports: [
    ThrottlerModule.forRoot([
      // Per IP address, on every route: 100 requests a minute.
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
    // ...
  ],
  providers: [
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true }) },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

Guard berjalan sebelum validasi, sehingga `accountEmail()` memeriksa bahwa `email` adalah string. `normalizeIp()` mengelompokkan alamat IPv6 berdasarkan prefiks `/64`-nya, seperti yang dilakukan tracker milik throttler sendiri, sehingga klien tidak bisa mendapatkan penghitung baru untuk setiap alamat dalam subnet-nya.

Guard didaftarkan di module root, sehingga berjalan sebelum guard autentikasi. Guard global berjalan sesuai urutan module, dan module root berada di urutan pertama. Artinya, bearer token yang ditebak juga dihitung terhadap batasan, alih-alih hanya ditolak dengan 401.

Terakhir, perketat batasan pada route yang memeriksa kata sandi atau mengirim email. Setiap `@Throttle()` menghitung per route, dan mengatur kedua batasan: per alamat IP dan per akun:

```typescript
@@filename(src/auth/auth.controller)
@Throttle({
  default: { limit: 30, ttl: minutes(15) },
  account: { limit: 5, ttl: minutes(15) },
})
@Post('sign-in')
// ...

@SkipThrottle({ account: true })
@Throttle({ default: { limit: 10, ttl: hours(1) } })
@Post('sign-up')
```

```typescript
@@filename(src/auth/tokens.controller)
@Throttle({
  default: { limit: 30, ttl: minutes(15) },
  account: { limit: 5, ttl: minutes(15) },
})
@Post()
```

```typescript
@@filename(src/auth/magic-link.controller)
@Throttle({
  default: { limit: 10, ttl: minutes(15) },
  account: { limit: 3, ttl: minutes(15) },
})
@Post()
```

```typescript
@@filename(src/auth/password-reset.controller)
import { accountEmail } from './account-email.js';
// ...

@Throttle({
  default: { limit: 10, ttl: minutes(15) },
  // Per address, from any IP address.
  account: { limit: 3, ttl: minutes(15), getTracker: accountEmail },
})
@Post('forgot')
```

`Throttle`, `SkipThrottle`, `minutes`, dan `hours` diimpor dari `@nestjs/throttler`. Batasan per alamat IP bersifat pertimbangan, karena kantor dan operator seluler menempatkan banyak pelanggan di balik satu alamat. Batasan `account` berlaku untuk setiap route yang body request-nya memiliki `email`, yaitu 5 request per 15 menit kecuali route tersebut mengaturnya sendiri; `@SkipThrottle({{ '{' }} account: true {{ '}' }})` mengecualikan suatu route.

- `forgot` menghitung per alamat, apa pun alamat IP-nya, sehingga tidak seorang pun dapat memenuhi kotak masuk pelanggan dengan tautan reset, baik dari satu alamat IP maupun banyak. Seseorang yang menghabiskan batasan tersebut hanya menunda request pelanggan itu sendiri: tautan yang mereka timbulkan dikirim ke pelanggan, dan semuanya berfungsi.
- Request magic-link menjaga email dan alamat IP secara bersama-sama. Sebuah tautan hanya berfungsi di browser yang memintanya, sehingga batasan per alamat saja akan memungkinkan siapa pun menghabiskan tautan pelanggan dari browser mereka sendiri, dan menghalangi pelanggan untuk masuk.
- Pendaftaran selalu menyebutkan alamat baru setiap kali, sehingga ia melewati batasan `account` dan batasan per alamat IP yang bekerja. Jika tidak, pelanggan yang kata sandinya beberapa kali gagal memenuhi aturan pendaftaran akan ditolak.

Kode dua faktor tidak memerlukan throttle tersendiri: package ini mengunci kode suatu akun setelah 5 kegagalan, dari alamat IP, route, atau transport mana pun. Begitu pula `POST /auth/password/reset`: token yang ditebak memerlukan satu pencarian, dan jumlahnya ada 2^256.

> info **Petunjuk** Di balik load balancer atau reverse proxy, setiap request tampak berasal dari proxy tersebut. Aktifkan `trust proxy`, sebagaimana dijelaskan pada bagian [Proxies](/security/rate-limiting#proxy) throttler, agar tracker dapat melihat alamat klien.

#### Simpan sesi dan token di basis data Anda

Sejauh ini, semua yang disimpan oleh package berada di memori: sesi, refresh token, autentikator dan kode pemulihan, serta tautan dan login yang tertunda. Data tersebut hilang saat restart, dan instance kedua dari API tidak akan melihatnya. Package ini tidak berkomunikasi langsung dengan basis data Anda. Package ini mendeskripsikan apa yang disimpannya sebagai enam interface, `SessionStore`, `RefreshTokenStore`, `MfaStore`, `MagicLinkStore`, `OidcStateStore`, dan `EmailTokenStore`, dan aplikasi Anda mengimplementasikannya dengan akses basis data yang sudah dimilikinya, lalu mendaftarkan implementasi tersebut.

Langkah ini menunjukkan implementasi tersebut dua kali, untuk dua ORM yang digunakan dalam tutorial rangkaian ini: pertama dengan Drizzle, yang merupakan jalur utama tutorial, dan kemudian, di bawah "Dengan TypeORM" di akhir langkah, store yang sama untuk aplikasi yang ORM-nya adalah TypeORM. Pilih salah satu dari keduanya.

Store ini menggunakan PostgreSQL dengan Drizzle, melalui [`@nestjs/drizzle`](/data/drizzle), yang diasumsikan langkah ini sudah dimiliki aplikasi Anda. `DrizzleModule` membuka pool `pg` dari URL basis data dan menyediakan basis data Drizzle, serta menutup pool saat aplikasi dimatikan, setelah package menyelesaikan pekerjaan yang masih berlangsung (misalnya tautan pengaturan ulang yang sedang dikirim). Tambahkan URL tersebut ke `.env`, dan daftarkan module di `AppModule`:

```bash
DATABASE_URL=postgres://localhost:5432/store
```

```typescript
@@filename(src/app.module)
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
// ...
@Module({
  imports: [
    // The Drizzle database, on a pg pool the module closes when the application shuts down.
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL! }),
    }),
    // ...
  ],
})
export class AppModule {}
```

Mulailah dengan tabel-tabelnya. Tabel-tabel ini adalah tabel Drizzle biasa dalam schema aplikasi, berdampingan dengan tabel Anda sendiri:

```typescript
@@filename(src/database/schema)
// The store's Drizzle tables. drizzle-kit generates the migrations from this file.
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// Authentication state: what DrizzleAuthenticationStore (src/auth) keeps for @nestjs/authentication.
// Tokens, links and sessions are stored by their SHA-256; TOTP secrets arrive encrypted.

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    lastActiveAt: at('last_active_at').notNull(),
    mfa: text('mfa', { enum: ['pending', 'verified'] }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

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
    // A family is revoked when any of its tokens is: that covers a successor saved after the revocation.
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);

export const mfaAuthenticators = pgTable('mfa_authenticators', {
  userId: text('user_id').primaryKey(),
  secret: text('secret').notNull(),
  confirmed: boolean('confirmed').notNull(),
  pendingSecret: text('pending_secret'),
  lastUsedStep: integer('last_used_step'),
});

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    userId: text('user_id').notNull(),
    codeHash: text('code_hash').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.codeHash] })],
);

export const mfaFailures = pgTable(
  'mfa_failures',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: text('user_id').notNull(),
    failedAt: at('failed_at').notNull(),
  },
  (table) => [
    index('mfa_failures_user_id_failed_at_idx').on(table.userId, table.failedAt),
    index('mfa_failures_failed_at_idx').on(table.failedAt),
  ],
);

export const magicLinks = pgTable(
  'magic_links',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    redirectTo: text('redirect_to'),
  },
  (table) => [index('magic_links_expires_at_idx').on(table.expiresAt)],
);

export const oidcLogins = pgTable(
  'oidc_logins',
  {
    state: text('state').primaryKey(),
    provider: text('provider').notNull(),
    codeVerifier: text('code_verifier').notNull(),
    nonce: text('nonce'),
    redirectTo: text('redirect_to'),
    // Set for "connect your Google account" from a signed-in session.
    linkUserId: text('link_user_id'),
    linkSessionId: text('link_session_id'),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [index('oidc_logins_expires_at_idx').on(table.expiresAt)],
);

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: text('id').primaryKey(),
    purpose: text('purpose', { enum: ['password-reset', 'email-verification'] }).notNull(),
    userId: text('user_id').notNull(),
    email: text('email').notNull(),
    fingerprint: text('fingerprint'),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [
    index('email_tokens_user_id_purpose_idx').on(table.userId, table.purpose),
    index('email_tokens_expires_at_idx').on(table.expiresAt),
  ],
);
```

- Sesi, token, dan tautan disimpan sebagai hash SHA-256 dari nilai yang ada di cookie dan email, rahasia TOTP diterima dalam keadaan terenkripsi dengan kunci Anda (lihat [autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor)), dan kode pemulihan diterima dalam bentuk hash dengan scrypt. Tidak ada apa pun di dalam tabel-tabel ini yang dapat diputar ulang.
- `revoked` berada pada setiap refresh token, bukan pada tabel famili: sebuah famili dianggap dicabut jika salah satu tokennya dicabut. Hal itu mencakup token yang disimpan setelah pencabutan, oleh refresh yang kalah dalam race condition.

Buat migrasi dari schema tersebut, lalu terapkan:

```bash
$ npx drizzle-kit generate --name=authentication
No config path provided, using default 'drizzle.config.ts'
Reading config file '/store/drizzle.config.ts'
8 tables
email_tokens 7 columns 2 indexes 0 fks
magic_links 5 columns 1 indexes 0 fks
mfa_authenticators 5 columns 0 indexes 0 fks
mfa_failures 3 columns 2 indexes 0 fks
mfa_recovery_codes 2 columns 0 indexes 0 fks
oidc_logins 9 columns 1 indexes 0 fks
refresh_tokens 9 columns 3 indexes 0 fks
sessions 7 columns 2 indexes 0 fks

[✓] Your SQL migration file ➜ drizzle/0000_authentication.sql 🚀
$ npx drizzle-kit migrate
No config path provided, using default 'drizzle.config.ts'
Reading config file '/store/drizzle.config.ts'
Using 'pg' driver for database querying
[✓] migrations applied successfully!
```

Sekarang store-nya. Ini adalah provider seperti yang lainnya: ia menyuntikkan basis data Drizzle, mengimplementasikan keenam interface dengan query builder Drizzle, dan mendaftarkan dirinya ke `AuthenticationStorage` milik package dari konstruktornya:

```typescript
@@filename(src/auth/drizzle-authentication.store)
import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type MagicLinkRecord,
  type MagicLinkStore,
  type MfaStore,
  type OidcStateStore,
  type OidcTransaction,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
  type TotpRecord,
} from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, gt, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  emailTokens,
  magicLinks,
  mfaAuthenticators,
  mfaFailures,
  mfaRecoveryCodes,
  oidcLogins,
  refreshTokens,
  sessions,
} from '../database/schema.js';

/**
 * Keeps sessions, refresh tokens, authenticators and pending links in
 * PostgreSQL, through Drizzle. Every method that decides whether something
 * works once is a single conditional statement, so the guarantees hold with
 * any number of API instances.
 */
@Injectable()
export class DrizzleAuthenticationStore
  implements SessionStore, RefreshTokenStore, MfaStore, MagicLinkStore, OidcStateStore, EmailTokenStore
{
  /** Pending links and logins kept per table: anyone can create them. */
  protected readonly maxPending: number = 100_000;

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({
      sessions: this,
      refreshTokens: this,
      mfa: this,
      magicLinks: this,
      oidcStates: this,
      emailTokens: this,
    });
  }

  // Sessions

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const [row] = await this.db.select().from(sessions).where(eq(sessions.id, id));
    return row && withoutNulls(row);
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.insert(sessions).values(record);
    await this.db.delete(sessions).where(lte(sessions.expiresAt, record.createdAt));
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Conditional: a session deleted by a sign-out stays deleted.
    await this.db
      .update(sessions)
      .set({ lastActiveAt })
      .where(and(eq(sessions.id, id), lt(sessions.lastActiveAt, lastActiveAt)));
  }

  // Whether this call deleted it: of two rotations of a session, or a rotation and a sign-out, one wins.
  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db.delete(sessions).where(eq(sessions.id, id)).returning({ id: sessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.select().from(sessions).where(eq(sessions.userId, userId));
    return rows.map(withoutNulls);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  // Refresh tokens

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const [row] = await this.db.select().from(refreshTokens).where(eq(refreshTokens.id, id));
    if (!row) {
      return undefined;
    }
    const { revoked: _, ...token } = row;
    return withoutNulls(token);
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.db.insert(refreshTokens).values(record);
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

  // Authenticators, recovery codes and failed attempts

  async getTotp(userId: string): Promise<TotpRecord | undefined> {
    const [row] = await this.db.select().from(mfaAuthenticators).where(eq(mfaAuthenticators.userId, userId));
    if (!row) {
      return undefined;
    }
    const { userId: _, ...totp } = row;
    return withoutNulls(totp);
  }

  async saveTotp(userId: string, record: TotpRecord | null): Promise<void> {
    if (!record) {
      await this.db.delete(mfaAuthenticators).where(eq(mfaAuthenticators.userId, userId));
      return;
    }
    const values = { secret: record.secret, confirmed: record.confirmed, pendingSecret: record.pendingSecret ?? null };
    await this.db
      .insert(mfaAuthenticators)
      .values({ userId, ...values, lastUsedStep: record.lastUsedStep })
      .onConflictDoUpdate({
        target: mfaAuthenticators.userId,
        // Never lower the claimed step: the record may have been read before a claim.
        set: { ...values, lastUsedStep: sql`greatest(${mfaAuthenticators.lastUsedStep}, excluded.last_used_step)` },
      });
  }

  async claimTotpStep(userId: string, step: number): Promise<boolean> {
    // Conditional: a code's time step is accepted once.
    const claimed = await this.db
      .update(mfaAuthenticators)
      .set({ lastUsedStep: step })
      .where(
        and(
          eq(mfaAuthenticators.userId, userId),
          or(isNull(mfaAuthenticators.lastUsedStep), lt(mfaAuthenticators.lastUsedStep, step)),
        ),
      )
      .returning({ userId: mfaAuthenticators.userId });
    return claimed.length === 1;
  }

  async saveRecoveryCodes(userId: string, hashes: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
      if (hashes.length > 0) {
        await tx.insert(mfaRecoveryCodes).values([...new Set(hashes)].map((codeHash) => ({ userId, codeHash })));
      }
    });
  }

  async consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
    // Conditional: of two requests with the same code, one deletes the row.
    const consumed = await this.db
      .delete(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, userId), eq(mfaRecoveryCodes.codeHash, hash)))
      .returning({ userId: mfaRecoveryCodes.userId });
    return consumed.length === 1;
  }

  countRecoveryCodes(userId: string): Promise<number> {
    return this.db.$count(mfaRecoveryCodes, eq(mfaRecoveryCodes.userId, userId));
  }

  async recordMfaFailure(userId: string, windowMs: number, now: number): Promise<number> {
    // Insert, then count, each committed on its own (no transaction): every attempt
    // counts itself and all those recorded before it.
    await this.db.insert(mfaFailures).values({ userId, failedAt: new Date(now) });
    const failures = await this.countMfaFailures(userId, windowMs, now);
    await this.db.delete(mfaFailures).where(lte(mfaFailures.failedAt, new Date(now - windowMs)));
    return failures;
  }

  countMfaFailures(userId: string, windowMs: number, now: number): Promise<number> {
    return this.db.$count(
      mfaFailures,
      and(eq(mfaFailures.userId, userId), gt(mfaFailures.failedAt, new Date(now - windowMs))),
    );
  }

  async clearMfaFailures(userId: string): Promise<void> {
    await this.db.delete(mfaFailures).where(eq(mfaFailures.userId, userId));
  }

  // Magic links

  async saveMagicLink(record: MagicLinkRecord): Promise<void> {
    await this.db.insert(magicLinks).values(record);
    await this.trim(magicLinks, record.createdAt);
  }

  async consumeMagicLink(id: string): Promise<MagicLinkRecord | undefined> {
    // DELETE … RETURNING: of two requests with the same link, one gets the row.
    const [row] = await this.db.delete(magicLinks).where(eq(magicLinks.id, id)).returning();
    return row && withoutNulls(row);
  }

  // Sign-ins with Google in progress

  async saveOidcState({ link, ...login }: OidcTransaction): Promise<void> {
    await this.db.insert(oidcLogins).values({ ...login, linkUserId: link?.userId, linkSessionId: link?.sessionId });
    await this.trim(oidcLogins, login.createdAt);
  }

  async consumeOidcState(state: string): Promise<OidcTransaction | undefined> {
    const [row] = await this.db.delete(oidcLogins).where(eq(oidcLogins.state, state)).returning();
    if (!row) {
      return undefined;
    }
    const { linkUserId, linkSessionId, ...login } = withoutNulls(row);
    return linkUserId && linkSessionId ? { ...login, link: { userId: linkUserId, sessionId: linkSessionId } } : login;
  }

  // Password reset and email verification links

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.db.insert(emailTokens).values(record);
    await this.trim(emailTokens, record.createdAt);
  }

  async consumeEmailToken(id: string, purpose: EmailTokenPurpose): Promise<EmailTokenRecord | undefined> {
    const [row] = await this.db
      .delete(emailTokens)
      .where(and(eq(emailTokens.id, id), eq(emailTokens.purpose, purpose)))
      .returning();
    return row && withoutNulls(row);
  }

  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose): Promise<void> {
    await this.db.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
  }

  /** Deletes what expired, and past `maxPending`, what expires first. */
  private async trim(table: typeof magicLinks | typeof oidcLogins | typeof emailTokens, now: Date) {
    await this.db.delete(table).where(lte(table.expiresAt, now));
    const [cutoff] = await this.db
      .select({ expiresAt: table.expiresAt })
      .from(table)
      .orderBy(desc(table.expiresAt))
      .limit(1)
      .offset(this.maxPending);
    if (cutoff) {
      await this.db.delete(table).where(lte(table.expiresAt, cutoff.expiresAt));
    }
  }
}

/** A row without its NULL columns: the package's records leave optional fields out. */
type WithoutNulls<T> = { [K in keyof T as null extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as null extends T[K] ? K : never]?: Exclude<T[K], null>;
};

function withoutNulls<T extends object>(row: T): WithoutNulls<T> {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as WithoutNulls<T>;
}
```

Tambahkan ke provider `AuthModule`, seperti provider kredensial dan handler. Mendaftarkan di konstruktor sudah cukup: Nest membuat provider saat startup, sebelum request pertama.

```typescript
@@filename(src/auth/auth.module)
import { DrizzleAuthenticationStore } from './drizzle-authentication.store.js';
// ...
providers: [
  // ...
  MagicLinkMailer,
  DrizzleAuthenticationStore,
],
```

Saat startup, setelah rantai provider dan handler, module mencatat di mana setiap jenis state berada:

```bash
LOG [AuthenticationModule] AuthenticationRegistry: providers SessionAuth, JwtAuth; handlers EmailVerificationMailer (emailVerification), PasswordResetMailer (passwordReset), MagicLinkMailer (magicLink), AccountLinker (oidc)
LOG [AuthenticationModule] AuthenticationStorage: DrizzleAuthenticationStore
```

- **Satu provider atau beberapa.** `registerSource()` menerima interface berdasarkan nama, sehingga satu class dapat mengimplementasikan keenamnya, seperti di sini, atau beberapa class dapat membaginya: sebuah `RedisSessionStore` yang mendaftarkan `sessions`, dan class ini mendaftarkan lima lainnya. Store kedua untuk nama yang sama akan gagal saat startup, sambil menyebutkan kedua class tersebut.
- **Beberapa method harus berupa satu pernyataan.** Apa pun yang menentukan bahwa sesuatu hanya berfungsi sekali adalah satu pernyataan bersyarat, tidak pernah berupa pembacaan yang diikuti penulisan. `touchSession()` hanya memperbarui sesi yang masih ada, sehingga request yang berpacu dengan sign-out tidak dapat menghidupkan kembali sesi tersebut. `deleteSession()` menyelesaikan apakah ia menghapus baris tersebut, sehingga dari dua rotasi pada satu sesi, atau satu rotasi dan satu sign-out, tepat satu yang menang. `markRefreshTokenUsed()`, `claimTotpStep()`, dan `consumeRecoveryCode()` menghitung baris yang mereka ubah, dan ketiga method `consume` adalah `DELETE … RETURNING`. `saveTotp()` mempertahankan langkah waktu yang lebih besar dengan `greatest()`, satu-satunya tempat store menulis SQL secara manual. `recordMfaFailure()` menyisipkan terlebih dahulu dan menghitung kemudian, di luar transaksi, sehingga lonjakan tebakan paralel tidak semuanya melihat hitungan yang rendah. Setiap method dari interface store memberikan aturannya, dan race condition yang dicegahnya, di dalam komentar dokumentasinya.
- **Pencatatan aktivitas bersifat best-effort.** Jika `touchSession()` gagal (batas waktu lock habis, replika read-only), request dan sign-out tetap berhasil. Sesi dipertahankan, `lastActiveAt` tidak berubah, dan sesi menjadi tidak aktif pada tenggat sebelumnya kecuali request berikutnya mencatat aktivitas. Setiap kegagalan memancarkan event `session-touch-failed`; log mendapatkan satu peringatan saat kegagalan dimulai, tidak ada saat kegagalan terus berlanjut, dan satu baris berisi jumlah kegagalan pada touch berikutnya yang berhasil.
- **Tabel tetap terbatas ukurannya.** Siapa pun dapat meminta magic link atau tautan pengaturan ulang, sehingga setiap penyimpanan menghapus entri yang sudah kedaluwarsa dan, jika melewati 100.000 baris tertunda dalam sebuah tabel, menghapus yang paling cepat kedaluwarsa terlebih dahulu. Sesi dan famili refresh-token yang kedaluwarsa dihapus saat yang baru ditulis.
- **Pengaturan ulang kata sandi dan verifikasi email tetap bekerja tanpa perubahan.** Tautan mereka sekarang berupa baris di `email_tokens`, dan mailer mereka tetap mengirimkannya melalui `@nestjs/mail`.
- **Produksi menolak memori.** Dengan `NODE_ENV` diatur ke `production`, module tidak akan dimulai selama store yang digunakan oleh fitur yang dikonfigurasi belum terdaftar, dan akan menyebutkan interface yang perlu diimplementasikan. Setiap fitur hanya membutuhkan store yang digunakannya: `MfaStore` hanya dengan `mfa`, dan `RefreshTokenStore` hanya dengan `accessToken` selama refresh token aktif. [Kontrak store](/security/authentication#kontrak-store) mencantumkannya. Store yang tidak digunakan oleh fitur yang Anda konfigurasikan akan gagal pada pembacaan pertamanya. `allowInMemoryStorage: true` di opsi module tetap berjalan di memori, tetapi setiap restart atau deploy akan mengeluarkan semua pengguna dan melupakan autentikator yang terdaftar, dan antar instance tidak saling berbagi data tersebut.

Jika pengguna Anda berada di basis data yang sama, `getSession()` dapat membaca pengguna setiap sesi dalam query yang sama dan meneruskannya sebagai `extra`, yang diterima oleh `validate()` milik `SessionAuth`: satu pembacaan per request, bukan dua. Beri tipe dengan kunci `sessionExtra` di sebelah `user` (`users` dan `toUser()` mewakili tabel Anda sendiri serta pemetaan yang mengecualikan hash kata sandi):

```typescript
@@filename(src/auth/auth-types)
import type { User } from '../users/user.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
    sessionExtra: { user: User };
  }
}
```

```typescript
@@filename(src/auth/drizzle-authentication.store)
async getSession(id: string): Promise<SessionRecord | undefined> {
  // Joined fresh on every read. A session whose user is gone reads as unknown.
  const [row] = await this.db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id));
  return row && { ...withoutNulls(row.session), extra: { user: toUser(row.user) } };
}
```

```typescript
@@filename(src/auth/session-auth.provider)
validate(session: SessionRecord) {
  return session.extra?.user ?? null;
}
```

`extra` tidak pernah disimpan: `createSession()` tidak pernah menerimanya, rotasi mengabaikannya, dan `listUserSessions()` sebaiknya tidak mengaturnya. Nilai ini juga tidak diekspos: `@CurrentSession()`, `request.session`, dan `AuthenticationContext.session` membawa sesi tanpa nilai tersebut, sehingga apa pun yang dibutuhkan handler dimasukkan ke dalam user yang dikembalikan `validate()`. Jangan menyalin user ke baris sesi alih-alih melakukan join: salinan tersebut akan menjadi usang ketika user berubah.

Package ini menyertakan aturannya sebagai pengujian. `authenticationStoreContract()` dari `@nestjs/authentication/testing` mengembalikan kasus pengujian yang bekerja dengan test runner mana pun, dan `concurrent: true` menambahkan pengujian race condition: refresh paralel pada satu token, penggunaan paralel pada satu kode atau tautan, lonjakan kode yang gagal, sign-out yang berpacu dengan request, penghapusan paralel pada satu sesi, dan rotasi yang berpacu dengan sign-out atau rotasi lain. Jalankan pengujian tersebut di PGlite dan, di mana pemanggilan benar-benar berpacu, di PostgreSQL:

```typescript
@@filename(test/drizzle-authentication.store.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { sql } from 'drizzle-orm';
import { drizzle as nodePostgres, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migrateNodePostgres } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as pglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { Pool } from 'pg';
import { DrizzleAuthenticationStore } from '../src/auth/drizzle-authentication.store.js';
import { startPostgres } from './support/postgres.js';

type Database = NodePgDatabase;

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

/** The store with a cap of 3 pending entries per table, so the suite can check it. */
class CappedStore extends DrizzleAuthenticationStore {
  protected override readonly maxPending = 3;
}

/** The store on empty tables, registered nowhere: the suite builds its own registry. */
async function emptyStore(db: Database) {
  await db.execute(
    sql`TRUNCATE sessions, refresh_tokens, mfa_authenticators, mfa_recovery_codes, mfa_failures, magic_links, oidc_logins, email_tokens`,
  );
  const store = new CappedStore(db, new AuthenticationStorage());
  return { sessions: store, refreshTokens: store, mfa: store, magicLinks: store, oidcStates: store, emailTokens: store };
}

describe('DrizzleAuthenticationStore on PGlite', () => {
  const client = new PGlite();
  const db = pglite({ client }) as unknown as Database;
  beforeAll(() => migratePglite(pglite({ client }), { migrationsFolder }));
  afterAll(() => client.close());

  for (const c of authenticationStoreContract(() => emptyStore(db), { concurrent: true, maxPending: 3 })) {
    it(c.name, c.run);
  }
});

// PostgreSQL on a pool of connections: the concurrency cases race for real.
const { postgres, reason } = await startPostgres();

describe.skipIf(!postgres)(`DrizzleAuthenticationStore on PostgreSQL${reason ? ` (skipped: ${reason})` : ''}`, () => {
  let pool: Pool;
  let db: Database;
  beforeAll(async () => {
    pool = new Pool({ connectionString: await postgres!.createDatabase('authentication_tutorial_store'), max: 10 });
    db = nodePostgres({ client: pool });
    await migrateNodePostgres(db, { migrationsFolder });
  });
  afterAll(async () => {
    await pool?.end();
    postgres!.stop();
  });

  for (const c of authenticationStoreContract(() => emptyStore(db), { concurrent: true, maxPending: 3 })) {
    it(c.name, c.run);
  }
});
```

`CappedStore` menurunkan batas baris tertunda sehingga `maxPending: 3` dapat memeriksanya. `startPostgres()` adalah helper pengujian yang membuat basis data sementara di server PostgreSQL, atau melewati kasus PostgreSQL jika tidak ada server tersebut. Store yang membaca baris lalu menuliskannya kembali akan lulus pengujian lain tetapi gagal pada pengujian ini.

**Dengan TypeORM.** Store yang sama untuk aplikasi yang ORM-nya adalah TypeORM, pada delapan tabel yang sama. Drizzle tetap menjadi jalur utama tutorial: gunakan store ini sebagai pengganti store di atas, bukan berdampingan dengannya. Tabel-tabelnya berupa entity, dan setiap kolom menyatakan tipenya, sehingga TypeORM CLI, yang memuatnya tanpa metadata decorator, melihat schema yang sama seperti aplikasi:

```typescript
@@filename(src/typeorm/authentication.entities)
import type { EmailTokenPurpose, MfaState } from '@nestjs/authentication';
import { Column, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

// The authentication tables, read and written by TypeOrmAuthenticationStore: the same
// tables as the Drizzle schema in src/database/schema.ts. Every column states its type, so
// the entities load the same with or without emitted decorator metadata (the TypeORM CLI
// runs them through tsx, which emits none). Tokens, links and sessions are stored by their
// SHA-256; TOTP secrets arrive encrypted.

/** What a `jsonb` column holds: a column typed `unknown` doesn't fit TypeORM's insert types. */
export type Json = object | string | number | boolean | null;

@Entity('sessions')
@Index('sessions_user_id_idx', ['userId'])
@Index('sessions_expires_at_idx', ['expiresAt'])
export class SessionEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', name: 'last_active_at' })
  lastActiveAt: Date;

  @Column({ type: 'text', nullable: true })
  mfa: MfaState | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, Json> | null;
}

@Entity('refresh_tokens')
@Index('refresh_tokens_family_id_idx', ['familyId'])
@Index('refresh_tokens_user_id_idx', ['userId'])
@Index('refresh_tokens_family_expires_at_idx', ['familyExpiresAt'])
export class RefreshTokenEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text', name: 'family_id' })
  familyId: string;

  @Column({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', name: 'family_expires_at' })
  familyExpiresAt: Date;

  @Column({ type: 'timestamptz', name: 'used_at', nullable: true })
  usedAt: Date | null;

  // A family is revoked when any of its tokens is: that covers a successor saved after the revocation.
  @Column({ type: 'boolean', default: false })
  revoked: boolean;

  @Column({ type: 'jsonb', nullable: true })
  claims: Record<string, Json> | null;
}

@Entity('mfa_authenticators')
export class MfaAuthenticatorEntity {
  @PrimaryColumn({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'text' })
  secret: string;

  @Column({ type: 'boolean' })
  confirmed: boolean;

  @Column({ type: 'text', name: 'pending_secret', nullable: true })
  pendingSecret: string | null;

  @Column({ type: 'integer', name: 'last_used_step', nullable: true })
  lastUsedStep: number | null;
}

@Entity('mfa_recovery_codes')
export class MfaRecoveryCodeEntity {
  @PrimaryColumn({ type: 'text', name: 'user_id' })
  userId: string;

  @PrimaryColumn({ type: 'text', name: 'code_hash' })
  codeHash: string;
}

@Entity('mfa_failures')
@Index('mfa_failures_user_id_failed_at_idx', ['userId', 'failedAt'])
@Index('mfa_failures_failed_at_idx', ['failedAt'])
export class MfaFailureEntity {
  @PrimaryGeneratedColumn('identity', { type: 'integer', generatedIdentity: 'ALWAYS' })
  id: number;

  @Column({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'timestamptz', name: 'failed_at' })
  failedAt: Date;
}

@Entity('magic_links')
@Index('magic_links_expires_at_idx', ['expiresAt'])
export class MagicLinkEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text' })
  email: string;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'text', name: 'redirect_to', nullable: true })
  redirectTo: string | null;
}

@Entity('oidc_logins')
@Index('oidc_logins_expires_at_idx', ['expiresAt'])
export class OidcLoginEntity {
  @PrimaryColumn({ type: 'text' })
  state: string;

  @Column({ type: 'text' })
  provider: string;

  @Column({ type: 'text', name: 'code_verifier' })
  codeVerifier: string;

  @Column({ type: 'text', nullable: true })
  nonce: string | null;

  @Column({ type: 'text', name: 'redirect_to', nullable: true })
  redirectTo: string | null;

  // Set for "connect your Google account" from a signed-in session.
  @Column({ type: 'text', name: 'link_user_id', nullable: true })
  linkUserId: string | null;

  @Column({ type: 'text', name: 'link_session_id', nullable: true })
  linkSessionId: string | null;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;
}

@Entity('email_tokens')
@Index('email_tokens_user_id_purpose_idx', ['userId', 'purpose'])
@Index('email_tokens_expires_at_idx', ['expiresAt'])
export class EmailTokenEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text' })
  purpose: EmailTokenPurpose;

  @Column({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'text' })
  email: string;

  @Column({ type: 'text', nullable: true })
  fingerprint: string | null;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;
}
```

TypeORM CLI dan `TypeOrmModule` berbagi satu set opsi dalam sebuah berkas data source:

```typescript
@@filename(src/typeorm/data-source)
import { DataSource, type DataSourceOptions } from 'typeorm';
import {
  EmailTokenEntity,
  MagicLinkEntity,
  MfaAuthenticatorEntity,
  MfaFailureEntity,
  MfaRecoveryCodeEntity,
  OidcLoginEntity,
  RefreshTokenEntity,
  SessionEntity,
} from './authentication.entities.js';
import { Authentication1790235914534 } from './migrations/1790235914534-Authentication.js';

/** What the application's TypeOrmModule and the TypeORM CLI share. */
export const dataSourceOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [
    SessionEntity,
    RefreshTokenEntity,
    MfaAuthenticatorEntity,
    MfaRecoveryCodeEntity,
    MfaFailureEntity,
    MagicLinkEntity,
    OidcLoginEntity,
    EmailTokenEntity,
  ],
  migrations: [Authentication1790235914534],
} satisfies DataSourceOptions;

// The TypeORM CLI's data source: `migration:generate` compares the entities with this database.
export default new DataSource(dataSourceOptions);
```

Buat migrasi dari entity, terhadap basis data yang migrasi sebelumnya sudah diterapkan, terapkan migrasi tersebut, dan periksa bahwa entity dan basis data sudah sesuai. CLI memerlukan loader TypeScript untuk berkas data source; contoh ini menggunakan `tsx`:

```bash
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Authentication -d src/typeorm/data-source.ts --pretty
Migration /store/src/typeorm/migrations/1790235914534-Authentication.ts has been generated successfully.
$ npx tsx ./node_modules/typeorm/cli.js migration:run -d src/typeorm/data-source.ts
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Check -d src/typeorm/data-source.ts --check
No changes in database schema were found
```

Migrasi yang dihasilkannya, `1790235914534-Authentication.ts`, adalah pernyataan `CREATE TABLE` dan `CREATE INDEX` untuk delapan tabel di atas, dan `migrations` di data source mencantumkannya. Sekarang store-nya, di bawah aturan yang sama seperti store Drizzle:

```typescript
@@filename(src/typeorm/typeorm-authentication.store)
import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type MagicLinkRecord,
  type MagicLinkStore,
  type MfaStore,
  type OidcStateStore,
  type OidcTransaction,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
  type TotpRecord,
} from '@nestjs/authentication';
import {
  DataSource,
  IsNull,
  LessThan,
  LessThanOrEqual,
  MoreThan,
  Or,
  type EntityTarget,
  type FindOptionsWhere,
  type ObjectLiteral,
} from 'typeorm';
import {
  EmailTokenEntity,
  MagicLinkEntity,
  MfaAuthenticatorEntity,
  MfaFailureEntity,
  MfaRecoveryCodeEntity,
  OidcLoginEntity,
  RefreshTokenEntity,
  SessionEntity,
  type Json,
} from './authentication.entities.js';

/**
 * Keeps sessions, refresh tokens, authenticators and pending links in
 * PostgreSQL, through TypeORM: the Drizzle store above, on the same
 * tables. Every method that decides whether something works once is a
 * single conditional statement, so the guarantees hold with any number of
 * API instances.
 */
@Injectable()
export class TypeOrmAuthenticationStore
  implements SessionStore, RefreshTokenStore, MfaStore, MagicLinkStore, OidcStateStore, EmailTokenStore
{
  /** Pending links and logins kept per table: anyone can create them. */
  protected readonly maxPending: number = 100_000;

  constructor(
    private readonly dataSource: DataSource,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({
      sessions: this,
      refreshTokens: this,
      mfa: this,
      magicLinks: this,
      oidcStates: this,
      emailTokens: this,
    });
  }

  private get manager() {
    return this.dataSource.manager;
  }

  // Sessions

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.manager.findOneBy(SessionEntity, { id });
    return row ? withoutNulls(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    // JSON-safe: the package stores what `session.metadata` returned, as JSON.
    const metadata = (record.metadata ?? null) as Record<string, Json> | null;
    await this.manager.insert(SessionEntity, { ...record, mfa: record.mfa ?? null, metadata });
    await this.manager.delete(SessionEntity, { expiresAt: LessThanOrEqual(record.createdAt) });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Conditional: a session deleted by a sign-out stays deleted.
    await this.manager.update(SessionEntity, { id, lastActiveAt: LessThan(lastActiveAt) }, { lastActiveAt });
  }

  // Whether this call deleted it: of two rotations of a session, or a rotation and a sign-out, one wins.
  async deleteSession(id: string): Promise<boolean> {
    const { affected } = await this.manager.delete(SessionEntity, { id });
    return (affected ?? 0) > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.manager.findBy(SessionEntity, { userId });
    return rows.map(withoutNulls);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.manager.delete(SessionEntity, { userId });
  }

  // Refresh tokens

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.manager.findOneBy(RefreshTokenEntity, { id });
    if (!row) {
      return undefined;
    }
    const { revoked: _, ...token } = row;
    return withoutNulls(token);
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    const claims = (record.claims ?? null) as Record<string, Json> | null;
    await this.manager.insert(RefreshTokenEntity, { ...record, usedAt: record.usedAt ?? null, claims });
    // Locked in id order, like the revocations: otherwise revoking an expired family, which
    // this deletes, can deadlock with it.
    const expired = this.manager
      .createQueryBuilder(RefreshTokenEntity, 'expired')
      .select('expired.id')
      .where('expired.familyExpiresAt <= :at', { at: record.createdAt })
      .orderBy('expired.id')
      .setLock('pessimistic_write');
    await this.manager
      .createQueryBuilder()
      .delete()
      .from(RefreshTokenEntity)
      .where(`id IN (${expired.getQuery()})`, expired.getParameters())
      .execute();
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // Conditional: of two refreshes with the same token, one updates the row.
    const { affected } = await this.manager.update(RefreshTokenEntity, { id, usedAt: IsNull() }, { usedAt: at });
    return affected === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.revokeRefreshTokens('familyId', familyId);
  }

  isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.manager.existsBy(RefreshTokenEntity, { familyId, revoked: true });
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.revokeRefreshTokens('userId', userId);
  }

  /**
   * Locks the rows in id order before updating them. Parallel refreshes of a reused token each
   * revoke the family, and two multi-row UPDATEs that lock the same rows in different orders
   * deadlock: the loser would answer with a 500 instead of a 401.
   */
  private async revokeRefreshTokens(column: 'familyId' | 'userId', value: string): Promise<void> {
    const locked = this.manager
      .createQueryBuilder(RefreshTokenEntity, 'locked')
      .select('locked.id')
      .where(`locked.${column} = :value`, { value })
      .orderBy('locked.id')
      .setLock('pessimistic_write');
    await this.manager
      .createQueryBuilder()
      .update(RefreshTokenEntity)
      .set({ revoked: true })
      .where(`id IN (${locked.getQuery()})`, locked.getParameters())
      .execute();
  }

  // Authenticators, recovery codes and failed attempts

  async getTotp(userId: string): Promise<TotpRecord | undefined> {
    const row = await this.manager.findOneBy(MfaAuthenticatorEntity, { userId });
    if (!row) {
      return undefined;
    }
    const { userId: _, ...totp } = row;
    return withoutNulls(totp);
  }

  async saveTotp(userId: string, record: TotpRecord | null): Promise<void> {
    if (!record) {
      await this.manager.delete(MfaAuthenticatorEntity, { userId });
      return;
    }
    // An upsert that never lowers the claimed step: the record may have been read before a
    // claim. GREATEST() over the conflicting row is beyond the upsert API, so this one is SQL.
    await this.manager.query(
      `INSERT INTO mfa_authenticators (user_id, secret, confirmed, pending_secret, last_used_step)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE SET
         secret = EXCLUDED.secret,
         confirmed = EXCLUDED.confirmed,
         pending_secret = EXCLUDED.pending_secret,
         last_used_step = GREATEST(mfa_authenticators.last_used_step, EXCLUDED.last_used_step)`,
      [userId, record.secret, record.confirmed, record.pendingSecret ?? null, record.lastUsedStep ?? null],
    );
  }

  async claimTotpStep(userId: string, step: number): Promise<boolean> {
    // Conditional: a code's time step is accepted once.
    const { affected } = await this.manager.update(
      MfaAuthenticatorEntity,
      { userId, lastUsedStep: Or(IsNull(), LessThan(step)) },
      { lastUsedStep: step },
    );
    return affected === 1;
  }

  async saveRecoveryCodes(userId: string, hashes: string[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(MfaRecoveryCodeEntity, { userId });
      if (hashes.length > 0) {
        await manager.insert(MfaRecoveryCodeEntity, [...new Set(hashes)].map((codeHash) => ({ userId, codeHash })));
      }
    });
  }

  async consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
    // Conditional: of two requests with the same code, one deletes the row.
    const { affected } = await this.manager.delete(MfaRecoveryCodeEntity, { userId, codeHash: hash });
    return affected === 1;
  }

  countRecoveryCodes(userId: string): Promise<number> {
    return this.manager.countBy(MfaRecoveryCodeEntity, { userId });
  }

  async recordMfaFailure(userId: string, windowMs: number, now: number): Promise<number> {
    // Insert, then count, each committed on its own (no transaction): every attempt
    // counts itself and all those recorded before it.
    await this.manager.insert(MfaFailureEntity, { userId, failedAt: new Date(now) });
    const failures = await this.countMfaFailures(userId, windowMs, now);
    await this.manager.delete(MfaFailureEntity, { failedAt: LessThanOrEqual(new Date(now - windowMs)) });
    return failures;
  }

  countMfaFailures(userId: string, windowMs: number, now: number): Promise<number> {
    return this.manager.countBy(MfaFailureEntity, { userId, failedAt: MoreThan(new Date(now - windowMs)) });
  }

  async clearMfaFailures(userId: string): Promise<void> {
    await this.manager.delete(MfaFailureEntity, { userId });
  }

  // Magic links

  async saveMagicLink(record: MagicLinkRecord): Promise<void> {
    await this.manager.insert(MagicLinkEntity, { ...record, redirectTo: record.redirectTo ?? null });
    await this.trim(MagicLinkEntity, record.createdAt);
  }

  async consumeMagicLink(id: string): Promise<MagicLinkRecord | undefined> {
    // DELETE … RETURNING: of two requests with the same link, one gets the row.
    const [row] = await this.deleteReturning(MagicLinkEntity, { id });
    return row && withoutNulls(row);
  }

  // Sign-ins with Google in progress

  async saveOidcState({ link, ...login }: OidcTransaction): Promise<void> {
    await this.manager.insert(OidcLoginEntity, {
      ...login,
      nonce: login.nonce ?? null,
      redirectTo: login.redirectTo ?? null,
      linkUserId: link?.userId ?? null,
      linkSessionId: link?.sessionId ?? null,
    });
    await this.trim(OidcLoginEntity, login.createdAt);
  }

  async consumeOidcState(state: string): Promise<OidcTransaction | undefined> {
    const [row] = await this.deleteReturning(OidcLoginEntity, { state });
    if (!row) {
      return undefined;
    }
    const { linkUserId, linkSessionId, ...login } = withoutNulls(row);
    return linkUserId && linkSessionId ? { ...login, link: { userId: linkUserId, sessionId: linkSessionId } } : login;
  }

  // Password reset and email verification links

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.manager.insert(EmailTokenEntity, { ...record, fingerprint: record.fingerprint ?? null });
    await this.trim(EmailTokenEntity, record.createdAt);
  }

  async consumeEmailToken(id: string, purpose: EmailTokenPurpose): Promise<EmailTokenRecord | undefined> {
    const [row] = await this.deleteReturning(EmailTokenEntity, { id, purpose });
    return row && withoutNulls(row);
  }

  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose): Promise<void> {
    await this.manager.delete(EmailTokenEntity, { userId, purpose });
  }

  /** `DELETE … RETURNING *`, as rows of the entity: the query builder returns raw column names. */
  private async deleteReturning<T extends ObjectLiteral>(entity: EntityTarget<T>, where: FindOptionsWhere<T>): Promise<T[]> {
    const { raw } = await this.manager.createQueryBuilder().delete().from(entity).where(where).returning('*').execute();
    const columns = this.dataSource.getMetadata(entity).columns;
    return (raw as Record<string, unknown>[]).map(
      (row) => Object.fromEntries(columns.map((column) => [column.propertyName, row[column.databaseName]])) as T,
    );
  }

  /** Deletes what expired, and past `maxPending`, what expires first. */
  private async trim<T extends { expiresAt: Date }>(entity: EntityTarget<T>, now: Date) {
    await this.manager.delete(entity, { expiresAt: LessThanOrEqual(now) } as FindOptionsWhere<T>);
    const [cutoff] = await this.manager.find(entity, {
      select: { expiresAt: true } as never,
      order: { expiresAt: 'DESC' } as never,
      skip: this.maxPending,
      take: 1,
    });
    if (cutoff) {
      await this.manager.delete(entity, { expiresAt: LessThanOrEqual(cutoff.expiresAt) } as FindOptionsWhere<T>);
    }
  }
}

/** A row without its NULL columns: the package's records leave optional fields out. */
type WithoutNulls<T> = { [K in keyof T as null extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as null extends T[K] ? K : never]?: Exclude<T[K], null>;
};

function withoutNulls<T extends object>(row: T): WithoutNulls<T> {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as WithoutNulls<T>;
}
```

- **Pembaruan dan penghapusan bersyarat** menempatkan kondisi di dalam kriteria `update()` dan `delete()`, dengan `LessThan()`, `IsNull()`, dan `Or()`, lalu membaca `affected`. Jangan pernah menggunakan `save()`: itu akan menuliskan kembali sesi yang baru saja dihapus oleh sign-out.
- **`saveTotp()`** mempertahankan langkah waktu yang lebih besar dengan `GREATEST()` pada baris yang berkonflik, yang tidak dapat dinyatakan oleh API upsert, sehingga ini adalah satu-satunya pernyataan yang ditulis sebagai SQL, melalui `manager.query()`.
- **Method `consume`** adalah delete query builder dengan `returning('*')`. Ini mengembalikan baris mentah dengan nama kolom basis data, sehingga `deleteReturning()` memetakannya kembali ke property entity melalui metadata entity.
- **`recordMfaFailure()`** adalah dua pernyataan pada `dataSource.manager`, masing-masing di-commit sendiri, dan `saveRecoveryCodes()` adalah satu-satunya method di dalam `dataSource.transaction()`.
- **Gunakan** sebagai pengganti store Drizzle: `TypeOrmModule.forRoot(dataSourceOptions)` di `AppModule` sebagai pengganti `DrizzleModule`, dan `TypeOrmAuthenticationStore` di provider `AuthModule` sebagai pengganti `DrizzleAuthenticationStore`. Store ini menyuntikkan `DataSource` yang disediakan oleh `TypeOrmModule`.

Rangkaian pengujian kontrak berjalan di atasnya tanpa perubahan. TypeORM terhubung melalui `pg`, sehingga rangkaian pengujian memerlukan server PostgreSQL dan akan dilewati tanpa server tersebut. Dua kasus tambahan memeriksa bahwa entity dan migrasi sesuai (apa yang diperiksa oleh `migration:generate --check`), serta bahwa store mendaftar untuk keenam kontrak saat disediakan di dalam module:

```typescript
@@filename(test/typeorm-authentication.store.e2e-spec)
/**
 * TypeOrmAuthenticationStore against the package's contract suite
 * (`@nestjs/authentication/testing`), on PostgreSQL (the server in
 * SQL_TEST_PG_URL, else a throwaway local cluster; see test/support/postgres.ts),
 * with the migration the TypeORM CLI generated. A pool, so the concurrency
 * cases race for real. Skipped, with the reason, without a server.
 */
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthenticationModule, AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/typeorm/data-source.js';
import { TypeOrmAuthenticationStore } from '../src/typeorm/typeorm-authentication.store.js';
import { startPostgres } from './support/postgres.js';

/** The store with a cap of 3 pending entries per table, so the suite can check it. */
class CappedStore extends TypeOrmAuthenticationStore {
  protected override readonly maxPending = 3;
}

const { postgres, reason } = await startPostgres();

describe.skipIf(!postgres)(`TypeOrmAuthenticationStore on PostgreSQL${reason ? ` (skipped: ${reason})` : ''}`, () => {
  let dataSource: DataSource;
  let url: string;

  beforeAll(async () => {
    url = await postgres!.createDatabase('authentication_tutorial_typeorm_store');
    dataSource = await new DataSource({ ...dataSourceOptions, url, poolSize: 10 }).initialize();
    await dataSource.runMigrations();
  });
  afterAll(async () => {
    await dataSource?.destroy();
    postgres!.stop();
  });

  /** The store on empty tables, registered nowhere: the suite builds its own registry. */
  async function emptyStore() {
    await dataSource.query(
      'TRUNCATE sessions, refresh_tokens, mfa_authenticators, mfa_recovery_codes, mfa_failures, magic_links, oidc_logins, email_tokens',
    );
    const store = new CappedStore(dataSource, new AuthenticationStorage());
    return { sessions: store, refreshTokens: store, mfa: store, magicLinks: store, oidcStates: store, emailTokens: store };
  }

  for (const c of authenticationStoreContract(emptyStore, { concurrent: true, maxPending: 3 })) {
    it(c.name, c.run);
  }

  it('has a migration that matches the entities (what `migration:generate --check` checks)', async () => {
    const { upQueries } = await dataSource.driver.createSchemaBuilder().log();
    expect(upQueries.map((query) => query.query)).toEqual([]);
  });

  it('registers itself for every contract when provided in a module', async () => {
    const log = vi.spyOn(Logger.prototype, 'log');
    const app = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot({ ...dataSourceOptions, url }), AuthenticationModule.forRoot()],
      providers: [TypeOrmAuthenticationStore],
    }).compile();
    await app.init();
    const storage = app.get(AuthenticationStorage);
    const store = app.get(TypeOrmAuthenticationStore);
    expect([storage.sessions, storage.refreshTokens, storage.mfa, storage.magicLinks, storage.oidcStates, storage.emailTokens]).toEqual(
      Array(6).fill(store),
    );
    expect(log).toHaveBeenCalledWith('AuthenticationStorage: TypeOrmAuthenticationStore');
    log.mockRestore();
    await app.close();
  });
});
```

> info **Petunjuk** Menggunakan Prisma? [Kontrak store](/security/authentication#kontrak-store), setelah tutorial, mencantumkan apa yang harus dijamin oleh setiap kontrak dan bagaimana Prisma menyatakan method atomik. Uji store Anda terhadap kasus-kasus yang sama.

#### Terbitkan API key untuk mitra

Penampungan kucing dan toko hewan peliharaan mengisi ulang stok dalam jumlah besar dari sistem inventaris mereka sendiri, dan beberapa pelanggan memesan ulang dengan skrip. Skrip tidak dapat mengisi formulir masuk, dan refresh token yang berubah setiap kali digunakan kurang cocok untuk job malam hari. Sebagai gantinya, berikan mereka API key: rahasia berumur panjang yang dibuat pelanggan di aplikasi web dan dicabut saat tidak lagi diperlukan. Skrip mengirimkan key-nya sebagai bearer token, dan bertindak sebagai pelanggan yang membuatnya.

Package akan memeriksa key tersebut, dan database Anda menyimpannya. Tambahkan tabel ke schema:

```typescript
@@filename(src/database/schema)
// API keys (src/auth/api-key-auth.provider.ts): the SHA-256 of each key, never the key.
export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    hash: text('hash').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (table) => [index('api_keys_user_id_idx').on(table.userId)],
);
```

Buat migration-nya, lalu terapkan (output dipangkas):

```bash
$ npx drizzle-kit generate --name=api_keys
...
9 tables
api_keys 5 columns 1 indexes 0 fks
...
[✓] Your SQL migration file ➜ drizzle/0001_api_keys.sql 🚀
$ npx drizzle-kit migrate
...
[✓] migrations applied successfully!
```

Provider kredensial ketiga meng-extend `ApiKeyProvider`, dan melakukan satu hal: menemukan key berdasarkan id-nya.

```typescript
@@filename(src/auth/api-key-auth.provider)
import { Injectable } from '@nestjs/common';
import { ApiKeyProvider, AuthenticationRegistry } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { apiKeys } from '../database/schema.js';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class ApiKeyAuth extends ApiKeyProvider<User> {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    // Keys look like cat_<id>_<secret>. The prefix tells secret scanners what they found.
    super({ prefix: 'cat', realm: 'store' });
    // Third in the chain, after SessionAuth and JwtAuth.
    registry.registerProvider(this, { order: 2 });
  }

  // Called with the id part of a key; the provider then checks the hash and the expiry.
  // Returning null (no such key, or its owner was deleted) rejects the key.
  async findKey(id: string) {
    const [key] = await this.db.select().from(apiKeys).where(eq(apiKeys.id, id));
    const user = key && (await this.usersRepository.findById(key.userId));
    return user ? { hash: key.hash, user, expiresAt: key.expiresAt } : null;
  }
}
```

Sebuah key berformat `cat_<id>_<secret>`: awalan, id publik berupa 16 karakter heksadesimal, dan secret berupa 256 bit acak. `findKey()` mencari id tersebut, dan provider melakukan sisanya. Provider membandingkan SHA-256 dari seluruh key dengan `hash` yang tersimpan, dalam waktu konstan dan dengan beban kerja yang sama untuk id yang tidak ada, serta menolak key sejak `expiresAt` dan seterusnya. Hash yang lambat seperti scrypt pada kata sandi tidak menambah manfaat di sini, karena tidak ada yang bisa menebak 256 bit acak, dan hal itu justru akan memperlambat setiap request. Key yang salah, kedaluwarsa, atau telah dicabut akan mendapatkan 401 dengan `error="invalid_token"`, seperti access token yang tidak valid.

`JwtAuth` membaca header `Authorization` yang sama. JWT selalu berisi dua titik sedangkan key tidak memilikinya sama sekali, sehingga `JwtAuth` menyerahkan key kepada `ApiKeyAuth`, mana pun di antara keduanya yang berjalan lebih dulu. Request tanpa kredensial tetap mendapatkan satu challenge, `Bearer realm="store"`, karena kedua provider menggunakan realm yang sama.

Sekarang endpoint yang membuat, menampilkan daftar, dan mencabut key:

```typescript
@@filename(src/auth/api-keys.controller)
import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { apiKeys } from '../database/schema.js';
import { ApiKeyAuth } from './api-key-auth.provider.js';
import { SessionAuth } from './session-auth.provider.js';

const ONE_YEAR = 365 * 24 * 60 * 60 * 1000;

// Managed from the web app, signed in with a session: a key can't create or revoke keys.
@Authenticate({ providers: [SessionAuth] })
@Controller('auth/api-keys')
export class ApiKeysController {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly apiKeyAuth: ApiKeyAuth,
  ) {}

  // The only response that contains the key: the table keeps its hash.
  @Post()
  async create(@CurrentUser('id') userId: string) {
    const { key, id, hash } = this.apiKeyAuth.generate();
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + ONE_YEAR);
    await this.db.insert(apiKeys).values({ id, userId, hash, createdAt, expiresAt });
    return { id, key, createdAt, expiresAt };
  }

  @Get()
  list(@CurrentUser('id') userId: string) {
    return this.db
      .select({ id: apiKeys.id, createdAt: apiKeys.createdAt, expiresAt: apiKeys.expiresAt })
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId));
  }

  // Revoked from the next request on. Another customer's key is a 404.
  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser('id') userId: string, @Param('id') id: string) {
    const revoked = await this.db
      .delete(apiKeys)
      .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
      .returning();
    if (revoked.length === 0) {
      throw new NotFoundException();
    }
  }
}
```

- `generate()` mengembalikan key, id, dan hash-nya. Tabel hanya menyimpan id dan hash, sehingga `create` adalah satu-satunya momen saat key dapat dilihat. Pelanggan yang kehilangan key dapat mencabutnya dan membuat yang baru.
- Controller hanya menerima `SessionAuth`, sehingga key dikelola dari aplikasi web. Di bawah `providers`, kredensial dari provider lain dianggap tidak ada: key yang bocor tidak dapat membuat key tambahan, atau mencabut key milik pemiliknya.
- Key kedaluwarsa setelah satu tahun, sehingga key yang terlupakan tidak berfungsi selamanya. Menghapus baris key akan mencabutnya mulai dari request berikutnya.

Daftarkan keduanya di `AuthModule`:

```typescript
@@filename(src/auth/auth.module)
import { ApiKeyAuth } from './api-key-auth.provider.js';
import { ApiKeysController } from './api-keys.controller.js';
// ...
controllers: [
  // ...
  SessionsController,
  ApiKeysController,
],
providers: [
  // ...
  DrizzleAuthenticationStore,
  ApiKeyAuth,
],
```

Key akan memasukkan pemiliknya di setiap route yang tidak menyebutkan provider-nya, termasuk `POST /orders`. Key tidak pernah dianggap sebagai faktor kedua: `PATCH /me/email` menanggapinya dengan `mfa_required`, sama seperti menanggapi session yang belum melewati kode. Untuk membatasi route agar hanya menerima key, atau mengecualikannya dari key, cantumkan provider yang diterima route tersebut di `@Authenticate()`. Di dalam handler, `@CurrentSession()` menyimpan `keyId` milik key tersebut, dengan `method` diatur ke `api-key`, sehingga audit log dapat mencatat key mana yang membuat pesanan. Key yang hanya boleh membaca, atau hanya memesan, merupakan masalah izin (permission), yang menjadi tujuan dari [`@nestjs/authorization`](/security/authorization).

**Dengan TypeORM.** Tabel tersebut merupakan sebuah entity, di samping entity milik toko:

```typescript
@@filename(src/typeorm/api-key.entity)
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// The api_keys table of src/database/schema.ts, for an application on TypeORM.
@Entity('api_keys')
@Index('api_keys_user_id_idx', ['userId'])
export class ApiKeyEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text', name: 'user_id' })
  userId: string;

  @Column({ type: 'text' })
  hash: string;

  @Column({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;
}
```

Cantumkan entity tersebut di `entities` milik data source, dan migration-nya, yang dibuat sama seperti tabel-tabel toko, di `migrations`. `findKey()` membaca baris melalui repository entity tersebut menggunakan `findOneBy()`, dan controller menulisnya menggunakan `insert()` dan `delete()`.

#### Coba sekarang

Terapkan [migration](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda), dan jalankan aplikasi dengan berkas `.env` dari bagian sebelumnya:

```bash
$ npm run start:dev -- --env-file .env
```

Di terminal lain, lakukan pendaftaran (sign up). Flag `-c` menyimpan cookie session ke sebuah berkas, dan `-b` mengirimkannya pada request berikutnya. `--json` (curl 7.82 atau lebih baru) mengirimkan `POST` dengan body JSON. Header response dipangkas di sini dan seterusnya:

```bash
$ curl -i localhost:3000/auth/sign-up -c ada.txt --json '{"email":"ada@example.com","password":"correct horse battery"}'
HTTP/1.1 201 Created
Set-Cookie: __Host-sid=q0L7c...; Max-Age=1209600; Path=/; HttpOnly; Secure; SameSite=Lax
{"id":"7b5d3c2e-...","email":"ada@example.com","emailVerified":false,"roles":["customer"]}
```

Session dan tautan verifikasi yang tertunda kini menjadi baris-baris di PostgreSQL. Id session adalah hash SHA-256 dari cookie tersebut, dan token tautannya tidak disimpan sama sekali:

```bash
$ psql "$DATABASE_URL" -c "SELECT user_id, mfa, metadata FROM sessions" -c "SELECT purpose, email FROM email_tokens"
               user_id                | mfa |          metadata
--------------------------------------+-----+-----------------------------
 7b5d3c2e-...                         |     | {"userAgent": "curl/8.7.1"}
(1 row)

      purpose       |      email
--------------------+-----------------
 email-verification | ada@example.com
(1 row)
```

Email verifikasi muncul di log aplikasi (`LogMailTransport` mencetak teks dari setiap email):

```bash
LOG [LogMailTransport] "Confirm your email address" to ada@example.com
DEBUG [LogMailTransport] Confirm the email address of your store account:

Confirm my address (http://localhost:3000/verify-email?token=Vb3x...)

If you didn't create an account, ignore this email.
```

Cookie tersebut membuat Ada masuk, tetapi alamat emailnya belum terverifikasi, sehingga ia belum dapat membuat pesanan. Kirimkan token kembali seperti yang akan dilakukan halaman verifikasi, maka pesanan akan berhasil diproses. Tanpa cookie, API akan merespons dengan 401:

```bash
$ curl localhost:3000/me -b ada.txt
{"id":"7b5d3c2e-...","email":"ada@example.com","emailVerified":false,"roles":["customer"]}

$ curl localhost:3000/orders -b ada.txt --json '{"items":[{"productId":"salmon-kibble-2kg","quantity":1}]}'
{"message":"Email address not verified","error":"email_unverified","statusCode":403,"errorCode":"email_unverified"}

$ curl localhost:3000/auth/email/verify --json '{"token":"Vb3x..."}'
{"email":"ada@example.com","emailVerified":true}

$ curl localhost:3000/orders -b ada.txt --json '{"items":[{"productId":"salmon-kibble-2kg","quantity":1}]}'
{"id":"f3a1...","userId":"7b5d3c2e-...","items":[{"productId":"salmon-kibble-2kg","quantity":1}],"total":2499,"status":"pending"}

$ curl -i localhost:3000/orders
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="store"
{"message":"Unauthorized","statusCode":401,"errorCode":"missing_credentials"}
```

Masuk sebagai aplikasi seluler, dan gunakan access token-nya. Perintah di bawah ini menggunakan [jq](https://jqlang.org/) untuk mengekstrak token:

```bash
$ TOKENS=$(curl -s localhost:3000/auth/token --json '{"email":"ada@example.com","password":"correct horse battery"}')
$ echo $TOKENS
{"accessToken":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...","refreshToken":"Qm4x...","expiresIn":900}
$ ACCESS=$(echo $TOKENS | jq -r .accessToken) REFRESH=$(echo $TOKENS | jq -r .refreshToken)

$ curl localhost:3000/orders -H "Authorization: Bearer $ACCESS"
[{"id":"f3a1...","userId":"7b5d3c2e-...","items":[{"productId":"salmon-kibble-2kg","quantity":1}],"total":2499,"status":"pending"}]
```

Refresh token hanya berfungsi sekali. Percobaan kedua dengan token yang sama dianggap sebagai pencurian, dan mencabut seluruh rangkaian (family) token tersebut:

```bash
$ curl localhost:3000/auth/token/refresh --json "{\"refreshToken\":\"$REFRESH\"}"
{"accessToken":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...","refreshToken":"n8Vb...","expiresIn":900}

$ curl localhost:3000/auth/token/refresh --json "{\"refreshToken\":\"$REFRESH\"}"
{"message":"Refresh token reused","error":"Unauthorized","statusCode":401}
```

Aktifkan autentikasi dua faktor. Tambahkan secret ke aplikasi authenticator, dan konfirmasi dengan kode yang ditampilkannya. Kode tersebut membuktikan bahwa peramban ini memiliki authenticator, sehingga session terverifikasi mulai dari titik ini, dengan cookie baru (`-c` menyimpannya):

```bash
$ curl -X POST localhost:3000/auth/mfa/enroll -b ada.txt
{"secret":"MZXW6YTBOI3DGNJS...","uri":"otpauth://totp/example.com:ada%40example.com?secret=MZXW6YTBOI3DGNJS...&issuer=example.com&algorithm=SHA1&digits=6&period=30"}

$ curl -i localhost:3000/auth/mfa/confirm -b ada.txt -c ada.txt --json '{"code":"492039"}'
HTTP/1.1 200 OK
Set-Cookie: __Host-sid=Kp4w...; Max-Age=1209571; Path=/; HttpOnly; Secure; SameSite=Lax
{"recoveryCodes":["7KQ2M-XR4PB","HT9WC-3MDNA","..."]}
```

> info **Petunjuk** Dengan [oath-toolkit](https://www.nongnu.org/oath-toolkit/) terpasang, `oathtool --totp -b` diikuti dengan secret akan mencetak kode saat ini di terminal.

Masuk kembali. Session baru akan berstatus tertunda hingga melewati faktor kedua, dan verifikasi akan mengganti cookie tersebut:

```bash
$ curl localhost:3000/auth/sign-in -b ada.txt -c ada.txt --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"mfaRequired":true}

$ curl localhost:3000/me -b ada.txt
{"message":"Second factor required","error":"mfa_required","statusCode":401,"errorCode":"mfa_required"}

$ curl localhost:3000/auth/mfa/verify -b ada.txt -c ada.txt --json '{"code":"815224"}'
{"mfa":"verified"}

$ curl -X PATCH localhost:3000/me/email -b ada.txt --json '{"email":"ada.lovelace@example.com"}'
{"id":"7b5d3c2e-...","email":"ada.lovelace@example.com","emailVerified":false,"roles":["customer"]}
```

Alamat baru belum terverifikasi, dan email verifikasi dikirimkan ke alamat tersebut:

```bash
LOG [LogMailTransport] "Confirm your email address" to ada.lovelace@example.com
```

Aplikasi seluler juga diminta untuk memasukkan kode:

```bash
$ curl localhost:3000/auth/token --json '{"email":"ada.lovelace@example.com","password":"correct horse battery"}'
{"message":"Second factor required","error":"mfa_required","statusCode":401,"errorCode":"mfa_required"}
```

Mulai proses masuk dengan Google. curl menampilkan pengalihan (redirect); buka URL yang sama di peramban untuk menyelesaikannya, dan Anda akan diarahkan ke `/orders` dalam keadaan sudah masuk:

```bash
$ curl -i 'localhost:3000/auth/oidc/google/login?redirectTo=/orders'
HTTP/1.1 302 Found
Set-Cookie: __Host-oidc_tx=Zq8...; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax
Location: https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=...&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fauth%2Foidc%2Fgoogle%2Fcallback&scope=openid+email+profile&state=pW4c...&code_challenge=...&code_challenge_method=S256&nonce=...
```

Minta magic link untuk pelanggan baru, Grace. Tautan ini hanya berfungsi di peramban yang memintanya, jadi simpan cookie yang diatur oleh response. Email akan muncul di log aplikasi:

```bash
$ curl -i localhost:3000/auth/magic-link -c grace.txt --json '{"email":"grace@example.com"}'
HTTP/1.1 202 Accepted
Set-Cookie: __Host-magic_link_tx=Vn3p...; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax
```

```bash
LOG [LogMailTransport] "Your sign-in link" to grace@example.com
DEBUG [LogMailTransport] Sign in to the store (http://localhost:3000/sign-in/magic?token=Hq2x...)

The link works once, for 15 minutes. If you didn't ask for it, ignore this email.
```

Kirimkan token kembali seperti yang dilakukan halaman, beserta cookie tersebut. Grace mendapatkan sebuah akun dengan alamat email terverifikasi dan sebuah session:

```bash
$ curl localhost:3000/auth/magic-link/consume -b grace.txt -c grace.txt --json '{"token":"Hq2x..."}'
{"redirectTo":"/","mfaRequired":false}

$ curl localhost:3000/me -b grace.txt
{"id":"c41e9a07-...","email":"grace@example.com","emailVerified":true,"roles":["customer"]}
```

Grace mengelola penampungan kucing, yang sistem inventarisnya memesan ulang pasir kucing secara otomatis. Buat sebuah key untuk sistem tersebut dari session-nya, lalu buat pesanan menggunakan key itu. Key tidak dapat membuat key lain, dan begitu Grace mencabutnya, key tersebut berhenti berfungsi:

```bash
$ API_KEY=$(curl -s -X POST localhost:3000/auth/api-keys -b grace.txt)
$ echo $API_KEY
{"id":"d2cb7a64f3279c6b","key":"cat_d2cb7a64f3279c6b_QiBr...","createdAt":"2026-09-22T10:02:41.067Z","expiresAt":"2027-09-22T10:02:41.067Z"}
$ KEY=$(echo $API_KEY | jq -r .key) KEY_ID=$(echo $API_KEY | jq -r .id)

$ curl localhost:3000/orders -H "Authorization: Bearer $KEY" --json '{"items":[{"productId":"clumping-litter-10l","quantity":20}]}'
{"id":"db8a...","userId":"c41e9a07-...","items":[{"productId":"clumping-litter-10l","quantity":20}],"total":31980,"status":"pending"}

$ curl -X POST localhost:3000/auth/api-keys -H "Authorization: Bearer $KEY"
{"message":"Unauthorized","statusCode":401,"errorCode":"missing_credentials"}

$ curl -i -X DELETE localhost:3000/auth/api-keys/$KEY_ID -b grace.txt
HTTP/1.1 204 No Content

$ curl -i localhost:3000/orders -H "Authorization: Bearer $KEY"
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="store", error="invalid_token", error_description="invalid api key"
{"message":"invalid api key","error":"Unauthorized","statusCode":401}
```

Tampilkan daftar session Ada, lalu keluarkan ia dari semua perangkat. Cookie lamanya akan berhenti berfungsi:

```bash
$ curl localhost:3000/auth/sessions -b ada.txt
[{"id":"eT0r...","createdAt":"2026-09-22T10:02:11.042Z","lastActiveAt":"2026-09-22T10:03:30.518Z","userAgent":"curl/8.7.1","current":true}]

$ curl -i -X POST localhost:3000/auth/sign-out-everywhere -b ada.txt
HTTP/1.1 204 No Content
Set-Cookie: __Host-sid=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax

$ curl localhost:3000/me -b ada.txt
{"message":"Unauthorized","statusCode":401,"errorCode":"missing_credentials"}
```

Ada lupa kata sandinya. Minta tautan atur ulang untuk alamat emailnya, dan untuk alamat yang belum didaftarkan oleh siapa pun: keduanya mendapatkan response 202 kosong yang sama, dan hanya Ada yang menerima email:

```bash
$ curl -i localhost:3000/auth/password/forgot --json '{"email":"ada.lovelace@example.com"}'
HTTP/1.1 202 Accepted

$ curl -i localhost:3000/auth/password/forgot --json '{"email":"nobody@example.com"}'
HTTP/1.1 202 Accepted
```

```bash
LOG [LogMailTransport] "Reset your password" to ada.lovelace@example.com
DEBUG [LogMailTransport] Someone asked to reset the password of your store account.

Choose a new password (http://localhost:3000/reset-password?token=Rt7k...)

The link works once, for an hour. If it wasn't you, ignore this email: your password stays as it is.
```

Pilih kata sandi baru dengan token tersebut, seperti yang dilakukan halaman atur ulang. Ada masuk kembali dalam status menunggu faktor kedua (session yang tertunda berlaku selama sepuluh menit, `mfa.pendingTtl`, oleh karena itu nilai `Max-Age` tersebut), dan kata sandi lama tidak lagi berfungsi:

```bash
$ curl -i localhost:3000/auth/password/reset -c ada.txt --json '{"token":"Rt7k...","password":"a brand new passphrase"}'
HTTP/1.1 200 OK
Set-Cookie: __Host-sid=Yb2d...; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax
{"mfaRequired":true}

$ curl localhost:3000/auth/sign-in --json '{"email":"ada.lovelace@example.com","password":"correct horse battery"}'
{"message":"Invalid email or password","error":"Unauthorized","statusCode":401}
```

Terakhir, tebak kata sandi Grace. Percobaan keenam dalam waktu 15 menit akan ditolak sebelum kata sandi diperiksa:

```bash
$ for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w '%{http_code} ' localhost:3000/auth/sign-in --json '{"email":"grace@example.com","password":"password123"}'; done
401 401 401 401 401 429
```

#### GraphQL dan WebSockets

Guard global, `@Public()`, `@CurrentUser()`, dan `AuthenticationContext` juga berfungsi di resolver GraphQL dan gateway WebSocket. Guard membaca cookie dan header dari request yang membawanya.

Di GraphQL, hal tersebut adalah `req` pada context GraphQL, sehingga opsi `context` harus berupa fungsi yang membangun context untuk setiap request. `context` yang diberikan sebagai objek akan menjadi satu objek yang sama untuk setiap request, dan aplikasi akan gagal saat startup. Nest hanya menjalankan guard dan interceptor global pada root resolver: untuk memproteksi field resolver juga, serta memberikannya `AuthenticationContext`, tambahkan `fieldResolverEnhancers: ['guards', 'interceptors']`.

```typescript
@@filename(src/app.module)
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: true,
  subscriptions: { 'graphql-ws': true },
  // Over graphql-ws there is no request per operation: the upgrade request stands in for it.
  context: ({ req, res, extra }) => ({ req: req ?? extra?.request, res }),
  fieldResolverEnhancers: ['guards', 'interceptors'],
}),
```

Melalui `graphql-ws`, setiap operasi pada socket berbagi upgrade request tersebut, dan setiap operasi yang memerlukan pengguna akan melakukan autentikasi ulang dengan cookie-nya, sehingga keluar dari semua perangkat akan menghentikan operasi berikutnya. `@CurrentUser()` memberikan pengguna tersendiri untuk setiap operasi, dan `null` untuk operasi `@Public()`. `req.user`, yang juga diatur oleh module untuk kode yang membaca request, menyimpan pengguna dari operasi terakhir yang diautentikasi: bacalah `@CurrentUser()` sebagai gantinya.

Nest tidak menjalankan guard apa pun pada `handleConnection()` milik gateway, jadi lakukan autentikasi handshake dengan `WsAuthenticator`:

```typescript
@@filename(src/orders/orders.gateway)
import type { IncomingMessage } from 'node:http';
import { WebSocketGateway, type OnGatewayConnection } from '@nestjs/websockets';
import { WsAuthenticator } from '@nestjs/authentication';
import type { WebSocket } from 'ws';

@WebSocketGateway()
export class OrdersGateway implements OnGatewayConnection {
  constructor(private readonly wsAuthenticator: WsAuthenticator) {}

  async handleConnection(client: WebSocket, request: IncomingMessage) {
    await this.wsAuthenticator.authenticateConnection(client, request);
  }
}
```

Ia menutup koneksi yang tidak memiliki pengguna yang masuk, dengan kode 1008, atau `disconnect()` milik socket.io; untuk tetap mengizinkan tamu, berikan argumen ketiga pada `authenticateConnection()` dengan opsi `required` bernilai `false`. Dengan socket.io, ia membaca header handshake, sehingga argumen `request` dapat dihilangkan. Handshake dari halaman situs lain bersifat anonim, sama seperti [penulisan lintas asal](/security/authentication#tambahkan-pendaftaran-dan-masuk). Guard kemudian melakukan autentikasi ulang pada setiap pesan, sehingga session yang dicabut berhenti berfungsi di tengah koneksi. `@CurrentUser()` berlaku per pesan, dan bernilai `null` pada pesan `@Public()`. `client.user` menyimpan pengguna dari pesan terakhir yang berhasil diautentikasi, dan dikosongkan begitu sebuah pesan ditolak karena kredensialnya.

[`@nestjs/authorization`](/security/authorization) memeriksa `@Can()` terhadap pengguna dari setiap pesan dan setiap operasi, bukan pengguna milik socket.

#### Pengujian

Pengujian end-to-end menjalankan `AppModule` yang sebenarnya, dengan tiga hal yang diubah. Database menggunakan [PGlite](https://pglite.dev), yaitu PostgreSQL yang dikompilasi ke WebAssembly, dengan migration asli Anda yang telah diterapkan, sehingga pengujian tidak memerlukan server. Email dikirimkan ke `InMemoryMailTransport`, yang menyimpan setiap email agar dapat dibaca oleh pengujian. Dan scrypt sengaja dibuat lambat, membutuhkan beberapa ratus milidetik dan memori 128 MiB per hash pada biaya default, sehingga pengujian menimpa `PasswordHasher` dengan yang lebih ringan. Aplikasi juga membaca pengaturannya saat bootstrap, sehingga pengujian memerlukan nilai uji untuk pengaturan tersebut:

```typescript
@@filename(vitest.config.e2e)
export default defineConfig({
  // ...
  test: {
    // ...
    env: {
      APP_URL: 'http://localhost:3000',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
      TOTP_ENCRYPTION_KEY: 'test-only-totp-key-of-at-least-32-chars',
      GOOGLE_CLIENT_ID: 'store.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-only-google-secret',
    },
  },
});
```

```typescript
@@filename(test/auth.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PGlite } from '@electric-sql/pglite';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { VerifyEmailMail } from '../src/auth/email-verification.mailer.js';
import { PasswordResetMail } from '../src/auth/password-reset.mailer.js';

describe('Authentication (e2e)', () => {
  const pglite = new PGlite(); // PostgreSQL in-process: no server to start
  const mailbox = new InMemoryMailTransport();
  let app: INestApplication;
  const ada = { email: 'ada@example.com', password: 'correct horse battery' };

  beforeAll(async () => {
    const db = drizzle({ client: pglite });
    // The app's migrations, the authentication tables included.
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken()) // the database DrizzleModule provides
      .useValue(db)
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  it('signs up, verifies the address, then reads the profile with the session cookie', async () => {
    const res = await request(app.getHttpServer()).post('/auth/sign-up').send(ada).expect(201);
    const cookie = res.headers['set-cookie'][0].split(';')[0];

    const mail = mailbox.assertSent({ to: ada.email, mail: VerifyEmailMail });
    const token = mail.link('/verify-email').searchParams.get('token');
    await request(app.getHttpServer()).post('/auth/email/verify').send({ token }).expect(200);

    await request(app.getHttpServer())
      .get('/me')
      .set('Cookie', cookie)
      .expect(200, { id: res.body.id, email: ada.email, emailVerified: true, roles: ['customer'] });
  });

  it('issues bearer tokens to the mobile app', async () => {
    const res = await request(app.getHttpServer()).post('/auth/token').send(ada).expect(200);

    await request(app.getHttpServer())
      .get('/orders')
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200, []);
  });

  it('resets a forgotten password', async () => {
    await request(app.getHttpServer()).post('/auth/password/forgot').send({ email: ada.email }).expect(202);
    // The email goes out after the response, which doesn't wait for it.
    const mail = await vi.waitFor(() => mailbox.assertSent({ to: ada.email, mail: PasswordResetMail }));
    const token = mail.link('/reset-password').searchParams.get('token');

    await request(app.getHttpServer())
      .post('/auth/password/reset')
      .send({ token, password: 'a brand new passphrase' })
      .expect(200);
    await request(app.getHttpServer()).post('/auth/sign-in').send(ada).expect(401);
  });

  it('rejects anonymous requests and wrong passwords', async () => {
    await request(app.getHttpServer()).get('/orders').expect(401);
    await request(app.getHttpServer())
      .post('/auth/sign-in')
      .send({ ...ada, password: 'not the password' })
      .expect(401);
  });
});
```

- `mailbox.assertSent()` mencari email terbaru ke suatu alamat dari class mail tertentu, dan `link()` mengembalikan tautan pertamanya yang berisi path tersebut sebagai `URL`. Itulah keseluruhan alur untuk tautan verifikasi, atur ulang, dan magic link: kirim, temukan tautannya, lalu ikuti.
- Email atur ulang dikirim setelah response diberikan (lihat [Atur ulang kata sandi yang terlupakan](/security/authentication#atur-ulang-kata-sandi-yang-terlupa)), sehingga pengujian menunggunya dengan `vi.waitFor()`. Email lainnya dikirim sebelum route merespons.
- `DrizzleAuthenticationStore` berjalan di PGlite sama seperti di PostgreSQL. PGlite hanya memiliki satu koneksi, sehingga dua request tidak pernah benar-benar beradu di sana; [pengujian kontrak](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda) milik store juga berjalan di PostgreSQL, di mana hal tersebut benar-benar terjadi.

Untuk memasukkan pengguna uji tanpa melalui route masuk, `SessionService.create()` mengembalikan cookie session, dan `TokenService.issue()` mengembalikan bearer token (untuk pengguna tanpa authenticator). Untuk menguji kode yang membaca `AuthenticationContext` tanpa HTTP, jalankan sebagai seorang pengguna: `run()` menerima hasil autentikasi (pengguna, dan secara opsional session) serta fungsi yang akan dijalankan.

#### Daftar periksa produksi

- **Daftarkan store untuk semua yang disimpan oleh module**, seperti pada [Simpan sesi dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda), dan terapkan tabel-tabelnya melalui migrasi Anda. Setiap instance aplikasi menggunakannya, sehingga restart tidak mengeluarkan siapa pun dari sesi. Module menolak untuk dimulai selama store yang digunakan oleh fitur yang dikonfigurasi belum terdaftar, tetapi hanya ketika `NODE_ENV` bernilai `production`: atur nilai tersebut, atau deployment yang melupakannya akan berjalan di memori tanpa apa pun selain satu baris log startup yang memberitahukannya. Jalankan pengujian kontrak package terhadap store Anda dengan `concurrent: true` di PostgreSQL: pengujian tersebut akan menggagalkan store yang membaca lalu menulis di tempat yang memerlukan satu pernyataan kondisional.
- **Konfigurasikan fitur yang sama di setiap aplikasi yang berbagi database pengguna.** Masing-masing menentukan dari opsinya sendiri apakah proses masuk meminta faktor kedua dan apakah keluar dari semua sesi mengakhiri refresh token. Jika ada aplikasi yang mengizinkan pengguna masuk mengonfigurasi `mfa`, setiap aplikasi lainnya juga harus melakukannya, atau pelanggan yang mendaftar melalui salah satu aplikasi dapat masuk ke aplikasi lain hanya dengan kata sandi. Demikian pula konfigurasikan `accessToken`, dengan refresh token aktif, di masing-masing aplikasi jika keluar dari semua sesi atau reset kata sandi di salah satunya juga harus mengeluarkan klien token dari aplikasi lainnya.
- **Kirim email melalui provider sungguhan.** Atur `SMTP_URL`, atau teruskan transport lain. `LogMailTransport` menulis setiap tautan ke log, sehingga siapa pun yang membaca log tersebut dapat masuk sebagai pelanggan.
- **Sajikan aplikasi melalui HTTPS**, karena cookie sesi bersifat `Secure`. Jika aplikasi web berjalan di origin yang berbeda dari API, cantumkan di `session.trustedOrigins`, atau proses masuk dan permintaan magic-link-nya akan ditolak, dan permintaan `POST` serta koneksi WebSocket-nya akan bersifat anonim. Di balik proxy yang menulis ulang `Host`, cantumkan juga origin publiknya di sana. Biarkan `cookie.secure` tetap aktif: cookie `SameSite=None` tanpanya akan gagal saat startup, karena browser akan menolaknya.
- **Panggil `app.enableCsrfProtection()` pada Nest 12.1 atau yang lebih baru**, dengan `trustedOrigins` yang sama. Ini menolak penulisan lintas origin ke setiap route, bukan hanya route yang menggunakan cookie sesi.
- **Simpan rahasia di secret manager**: rahasia JWT, kunci enkripsi TOTP, client secret Google, dan kredensial SMTP. Rotasi kunci TOTP seperti yang dijelaskan dalam [Tambahkan autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor).
- **Buat halaman verifikasi dan reset untuk melakukan POST terhadap token**, dan sajikan dari `APP_URL`. Pemindai email mengikuti tautan dengan permintaan GET; halaman yang menggunakan token saat dimuat akan membiarkan pemindai tersebut menghabiskannya.
- **Pastikan `forgot` tidak membocorkan informasi apa pun.** Balas dengan cara yang sama apa pun yang terjadi, seperti yang dilakukan [route `forgot`](/security/authentication#atur-ulang-kata-sandi-yang-terlupa), dan jangan `await` `request()`. Pendaftaran masih membalas 409 untuk alamat yang sudah memiliki akun; jika hal itu penting bagi Anda, balas pendaftaran dengan cara yang sama juga, lalu kirim email ke pemiliknya sebagai gantinya.
- **Daftarkan URI redirect produksi** di Google, dan atur `APP_URL` ke origin publik aplikasi.
- **Sesuaikan kapasitas server untuk scrypt.** Setiap hash pada biaya default memakan 128 MiB, di threadpool libuv (empat thread kecuali Anda mengatur `UV_THREADPOOL_SIZE`). Lonjakan proses masuk akan saling mengantre; throttler membatasinya. Pencarian DNS, akses file, dan koneksi Postgres baru menggunakan thread yang sama, sehingga lonjakan juga menundanya, kecuali Anda membatasi berapa banyak hash yang berjalan sekaligus, seperti yang ditunjukkan di bawah daftar ini.
- **Gunakan penyimpanan bersama untuk throttler**, seperti Redis. Penyimpanan defaultnya menghitung di memori masing-masing proses, sehingga setiap instance menghitung sendiri-sendiri dan restart atau deploy akan mereset hitungan tersebut. Aktifkan `trust proxy` di balik proxy. Untuk tebakan kata sandi yang tersebar di banyak alamat IP, tambahkan definisi throttler ketiga yang tracker-nya hanya berupa email. Berikan batas yang jauh di atas kesalahan ketik wajar pelanggan dalam sehari, dan lewati pada route selain masuk dan penerbitan token: siapa pun yang mengetahui alamat tersebut dapat menghabiskannya dan membuat pelanggan tidak dapat masuk dengan kata sandi hingga batas tersebut direset.
- **Rotasi sesi saat terjadi perubahan hak istimewa** dengan `SignInService.rotateSession()`. Setelah perubahan kata sandi yang dilakukan saat sedang masuk, atau ketika pelanggan mengaktifkan atau menonaktifkan autentikasi dua faktor, akhiri juga sesi dan refresh token mereka yang lain: `SessionService.revokeAll()` dengan sesi saat ini sebagai `except`, dan `TokenService.revokeAll()`. Siapa pun yang mengetahui kata sandi lama mungkin masih dalam keadaan masuk. [Reset kata sandi](/security/authentication#atur-ulang-kata-sandi-yang-terlupa) melakukan ini untuk Anda.
- **Tangani kunci API sebagai rahasia.** Tabel hanya menyimpan hash-nya, dan sebuah kunci hanya ditampilkan satu kali saat dibuat: database yang bocor tidak memberikan kunci kepada siapa pun, dan kunci yang hilang akan dicabut dan diganti, tidak pernah ditampilkan kembali. Kunci kedaluwarsa setelah satu tahun, jadi ingatkan pemiliknya untuk membuat kunci berikutnya selagi kunci lama masih berfungsi. Tambahkan pola `cat_` ke pemindai rahasia Anda (GitHub secret scanning mendukung pola kustom) untuk menemukan kunci yang ter-commit ke repositori, lalu cabut kunci tersebut. Request yang dibuat dengan kunci tidak memancarkan event apa pun: catat `keyId` dari `@CurrentSession()` di tempat yang Anda perlukan untuk mengetahui kunci mana yang melakukan apa. Reset kata sandi atau keluar dari semua sesi tidak memengaruhi kunci: cabut kunci pada event tersebut jika tindakan itu juga seharusnya memutus akses kunci.
- **Simpan jejak audit.** `AuthenticationEvents` memublikasikan setiap proses masuk dan keluar, perubahan faktor kedua, refresh token yang digunakan kembali, reset kata sandi, dan verifikasi email, pada stream `events$`-nya dan pada `node:diagnostics_channel`. Simpan di tempat tim keamanan Anda dapat mencarinya. Berikan peringatan pada event `mfa-failed` berulang dengan `locked: true` (seseorang yang memiliki kata sandi sedang menebak kode), dan pada banyak event `password-reset-requested` tanpa `userId` dari satu sumber (seseorang sedang mencari keberadaan akun), serta pada event `session-touch-failed`, yang berarti session store menolak penulisan.
- **Impor `AuthenticationModule` sebelum `AuthorizationModule`** jika Anda menambahkan `@nestjs/authorization`. Guard global berjalan sesuai urutan impor, dan otorisasi membutuhkan pengguna yang ditetapkan oleh autentikasi. Urutan sebaliknya akan gagal saat startup. `@nestjs/authorization` menolak handler yang tidak mendeklarasikan pemeriksaan, dan menghitung `@Public()` sebagai salah satunya: route publik tidak memerlukan `@Can.Anyone()`.

Untuk menjaga thread tetap bebas selama lonjakan proses masuk, jalankan lebih sedikit hash secara bersamaan daripada jumlah thread yang dimiliki threadpool, misalnya dengan [p-limit](https://github.com/sindresorhus/p-limit):

```typescript
@@filename(src/auth/limited-password-hasher)
import { PasswordHasher } from '@nestjs/authentication';
import pLimit from 'p-limit';

export class LimitedPasswordHasher extends PasswordHasher {
  private readonly hasher = new PasswordHasher();
  private readonly limit = pLimit(2);

  hash(password: string) {
    return this.limit(() => this.hasher.hash(password));
  }

  verify(password: string, encoded: string | null | undefined) {
    return this.limit(() => this.hasher.verify(password, encoded));
  }
}
```

Daftarkan dengan `provide: PasswordHasher` dan `useClass: LimitedPasswordHasher` di module yang service-nya menyuntikkan `PasswordHasher`. Panggil hasher internal, bukan `super`: `verify()` memanggil dirinya sendiri, sehingga pembatasan di sekitar `super.verify()` dapat menunggu dirinya sendiri selamanya. Jika Anda mengatur opsi `password`, teruskan nilai yang sama ke `super()` dan ke hasher internal. Reset kata sandi menggunakan hasher milik module itu sendiri, kecuali `hashPassword()` milik handler memanggil hasher ini.

#### Kontrak store

Tutorial ini [menulis store autentikasi dengan Drizzle](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda). Bagian ini merangkum apa yang diminta oleh keenam kontrak dari store mana pun, untuk menulisnya dengan ORM lain. Setiap method pada interface store menyebutkan aturannya dalam komentar dokumentasinya, beserta race condition yang dicegah oleh aturan tersebut, dan pengujian kontrak package memverifikasinya.

**Registrasi.** Sebuah store adalah provider singleton biasa yang mendaftarkan dirinya di constructor-nya menggunakan `registerSource()` pada `AuthenticationStorage` yang dapat diinjeksi, berdasarkan nama kontrak: `sessions`, `refreshTokens`, `mfa`, `magicLinks`, `oidcStates`, dan `emailTokens`. Nama method tidak pernah berulang di seluruh kontrak, sehingga satu class dapat mengimplementasikan keenamnya, atau beberapa class dapat membaginya. Registri langsung memeriksa bentuk setiap store, menolak store kedua untuk nama yang sama kecuali meneruskan `replace: true`, dan mengunci saat `AuthenticationModule` diinisialisasi sambil mencatat di mana setiap jenis state berada. Kontrak tanpa store akan menggunakan default in-memory-nya, yang kehilangan semua data saat restart dan tidak dibagikan antar-instance.

**Kontrak opsional.** Fitur yang tidak aktif kecuali Anda mengonfigurasinya membawa kontraknya sendiri, yang dijelaskan pada bagiannya masing-masing. Registri, penjaga produksi, dan aturan di bawah ini berlaku untuknya seperti keenam kontrak lainnya, dan rangkaian pengujian kontrak hanya memeriksanya ketika namanya ada di `contracts`.

**Penjaga produksi.** Dengan `NODE_ENV=production`, startup akan gagal selama kontrak yang digunakan oleh fitur yang dikonfigurasi belum memiliki store, dengan menyebutkan setiap interface yang hilang:

| Dikonfigurasi | Kontrak |
| --- | --- |
| sebuah `SessionCookieProvider` | `sessions` |
| `accessToken`, dengan refresh token aktif | `refreshTokens` |
| `accessToken`, dengan `refreshToken` diatur ke `false` | tidak ada |
| `mfa` | `mfa` |
| `magicLink` | `magicLinks` |
| `magicLink` dengan `code` | juga `magicLinkCodes` |
| `handoff` | `handoffs` |
| `oidc` | `sessions`, `oidcStates` |
| `passkey` | `sessions`, `passkeys` |
| `passwordReset` | `sessions`, `emailTokens` |
| `passwordReset` dengan `code` | juga `magicLinkCodes` |
| `emailVerification` | `emailTokens` |

Magic link yang memasukkan browser juga memerlukan store `sessions`, yang sudah diminta oleh baris provider sesi; aplikasi yang hanya [menukar kode dengan token](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link) tidak perlu mendaftarkan apa pun. Autentikasi dua faktor tidak aktif tanpa `mfa`: proses masuk tidak membaca kontrak `mfa`. Refresh token hanya ada bersama `accessToken`, jadi tanpanya, atau dengan `refreshToken` diatur ke `false`, keluar dari semua sesi dan mereset kata sandi hanya mengakhiri sesi saja. Kontrak yang tidak digunakan oleh fitur mana pun yang Anda konfigurasikan akan gagal pada pembacaan pertamanya alih-alih berjalan di memori. `allowInMemoryStorage: true` pada opsi module tetap menerima store in-memory, tetapi setiap restart atau deploy akan mengeluarkan semua orang dan melupakan autentikator yang terdaftar, serta instance tidak saling berbagi data tersebut.

**Method yang harus bersifat atomik.** Apa pun yang menentukan bahwa sesuatu hanya berfungsi satu kali harus berupa satu pernyataan kondisional, tidak pernah berupa pembacaan yang diikuti penulisan. Method lainnya adalah pembacaan, penyisipan, dan penghapusan biasa. Pencabutan refresh token, dan pembersihan keluarga yang kedaluwarsa di `saveRefreshToken()`, mengunci barisnya berdasarkan urutan id terlebih dahulu: dua pernyataan yang mengunci baris yang sama dalam urutan berbeda akan mengalami deadlock. Tidak ada satu pun yang mengambil transaksi Anda: state autentikasi ditulis sendiri, tidak pernah sebagai bagian dari transaksi bisnis.

| Kontrak | Method | Harus berupa | Mengapa |
| --- | --- | --- | --- |
| `SessionStore` | `touchSession()` | `UPDATE` bersyarat dari baris yang sudah ada, yang hanya memajukan `lastActiveAt` | request yang menulis ulang sesi setelah keluar akan menghidupkannya kembali |
| `SessionStore` | `deleteSession()` | `DELETE` yang mengembalikan apakah baris tersebut berhasil dihapus, dari jumlah barisnya | dari dua rotasi pada satu sesi, atau satu rotasi dan satu proses keluar, hanya satu yang boleh menang |
| `RefreshTokenStore` | `markRefreshTokenUsed()` | `UPDATE ... WHERE used_at IS NULL`, menghitung baris | pencuri dan pemilik yang melakukan refresh secara bersamaan tidak boleh sama-sama menang |
| `MfaStore` | `saveTotp()` | upsert yang mempertahankan nilai `lastUsedStep` yang lebih besar | menyimpan catatan tidak boleh membuka kembali langkah yang baru saja diklaim |
| `MfaStore` | `claimTotpStep()`, `consumeRecoveryCode()` | `UPDATE` bersyarat, `DELETE`, menghitung baris | kode yang diulang harus gagal |
| `MfaStore` | `recordMfaFailure()` | insert, lalu count, masing-masing di-commit sendiri | rentetan tebakan paralel tidak boleh semuanya melihat hitungan rendah |
| `MfaStore` | `saveRecoveryCodes()` | satu transaksi: hapus, lalu insert | pembaca tidak boleh melihat setengah batch |
| `MagicLinkCodeStore` | `saveMagicLinkCode()` | insert, lalu count, masing-masing di-commit sendiri | request paralel tidak boleh semuanya lolos di bawah batas kode per alamat dan tujuan |
| `MagicLinkCodeStore` | `attemptMagicLinkCodes()` | `UPDATE ... SET attempts = attempts + 1 ... RETURNING` | rentetan tebakan paralel masing-masing harus mendapatkan hitungannya sendiri |
| `HandoffStore` | `consumeHandoff()` | `DELETE ... RETURNING` | satu kode handoff tidak boleh menerbitkan token dua kali |
| `MagicLinkStore`, `OidcStateStore`, `EmailTokenStore` | `consumeMagicLink()`, `consumeOidcState()`, `consumeEmailToken()` | `DELETE ... RETURNING` | satu tautan tidak boleh memasukkan dua browser, atau menetapkan dua kata sandi |
| `PasskeyStore` | `consumePasskeyChallenge()` | `DELETE ... RETURNING` | satu jawaban terhadap tantangan tidak boleh melakukan masuk dua kali |
| `PasskeyStore` | `touchPasskey()` | `UPDATE` bersyarat yang hanya menaikkan penghitung (atau mempertahankan nilai 0 tetap 0), menghitung baris | dari dua jawaban dengan penghitung 6 dan 5, yang lebih rendah harus kalah, atau 6 dapat diulang |

Satu keluarga refresh token dianggap dicabut ketika salah satu tokennya dicabut, sehingga penerus yang disimpan setelah pencabutan juga ikut dicabut. Dan entri yang tertunda (magic link, login OIDC, email token) tetap dibatasi: setiap penyimpanan menghapus apa yang telah kedaluwarsa dan, jika melebihi batas, menghapus yang lebih dulu kedaluwarsa.

`touchSession()` bersifat best-effort: ketika gagal, request tetap dilanjutkan dengan sesi sebagaimana yang dibaca, dan event `session-touch-failed` melaporkannya. `getSession()` dapat menetapkan `extra` ke apa yang dibaca oleh query yang sama dengan sesi tersebut, biasanya penggunanya, untuk `SessionCookieProvider.validate()`. `createSession()` tidak pernah menerimanya, dan `listUserSessions()` tidak menetapkannya.

**Dengan Prisma.** Tutorial menyediakan store dengan Drizzle dan dengan TypeORM, pada tabel yang sama. Store Prisma mengikuti aturan yang sama:

- **Update dan delete bersyarat** (`touchSession()`, `deleteSession()`, `markRefreshTokenUsed()`, `claimTotpStep()`, `consumeRecoveryCode()`) adalah `updateMany()` atau `deleteMany()` dengan kondisi di dalam `where`, beserta `count`-nya: `deleteSession()` mengembalikan `count > 0`. Jangan pernah gunakan `upsert()` untuk `touchSession()`: hal itu dapat menulis kembali sesi yang baru saja dihapus.
- **Pencabutan refresh token** (`revokeRefreshTokenFamily()`, `revokeUserRefreshTokens()`) dan pembersihan di `saveRefreshToken()` mengunci barisnya terlebih dahulu berdasarkan urutan id. `updateMany()` dan `deleteMany()` tidak dapat melakukannya, jadi keduanya berupa raw SQL, dengan `$executeRaw`: `... WHERE id IN (SELECT id ... ORDER BY id FOR UPDATE)`.
- **`saveTotp()`** memerlukan `GREATEST(..., excluded.last_used_step)` dalam upsert-nya. API upsert Prisma tidak menerima ekspresi dari baris yang berkonflik, sehingga menggunakan raw SQL, dengan `$executeRaw`.
- **Method `consume`** adalah `delete()` dengan setiap kondisi di dalam `where` (id dan, untuk `consumeEmailToken()`, tujuannya), yang melempar `P2025` ketika tidak ada yang cocok: ubah itu menjadi `undefined`.
- **`recordMfaFailure()`** adalah dua pernyataan tersendiri: `create()`, lalu `count()`. Bukan `prisma.$transaction([create, count])`, yang menjalankan keduanya dalam satu transaksi yang baru di-commit setelah hitungan selesai.
- **`saveRecoveryCodes()`** adalah satu-satunya method yang memerlukan transaksi: `$transaction()`, yang bentuk array-nya cocok digunakan di sini.

**Uji** dengan suite dari `@nestjs/authentication/testing`, sebagaimana dilakukan di tutorial. `authenticationStoreContract()` mengembalikan kasus uji untuk test runner apa pun, bagi kontrak yang dikembalikan oleh factory Anda. `concurrent: true` menambahkan kondisi balapan: refresh paralel dari satu token, penggunaan paralel dari satu kode atau tautan, rentetan kode gagal, proses keluar yang berpacu dengan request, penghapusan paralel dari satu sesi, dan rotasi yang berpacu dengan proses keluar atau rotasi lain. Jalankan pada PostgreSQL dengan connection pool, tempat store yang membaca lalu menulis akan gagal menghadapinya. `maxPending` memeriksa batas pada entri tertunda, dengan batas kecil yang dikonfigurasi untuk pengujian. Suite ini mengabaikan `extra` saat membandingkan apa yang dikembalikan oleh `getSession()`, sehingga store yang melakukan join dengan pengguna tetap lolos.

#### Referensi

##### Opsi module

`AuthenticationModule.forRoot()` menerima opsi-opsi berikut, dan factory `forRootAsync()` mengembalikannya, kecuali `isGlobal` dan `globalGuard`, yang tetap berada di tingkat atas. Masa hidup dinyatakan dalam milidetik, atau string seperti `'30s'`, `'15m'`, dan `'14d'`, hingga 100 tahun; yang lebih lama akan gagal saat startup. Setiap grup yang memiliki jam juga menerima `now`, sebuah fungsi yang mengembalikan milidetik epoch, untuk pengujian.

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `isGlobal` | `true` | Daftarkan module secara global. |
| `globalGuard` | `true` | Daftarkan `AuthenticationGuard` sebagai guard global. Dengan `false`, route tetap terbuka hingga menggunakan `@UseGuards(AuthenticationGuard)`. |
| `allowInMemoryStorage` | `false` | Mulai dengan `NODE_ENV=production` saat kontrak yang digunakan oleh suatu fitur tidak memiliki store. Lihat [Simpan session dan token di database Anda](/security/authentication#simpan-sesi-dan-token-di-basis-data-anda). |
| `session.cookieName` | `__Host-sid` | Cookie session; `sid` saat `cookie` mengecualikan awalan `__Host-`. |
| `session.absoluteTtl` | `'7d'` | Masa aktif maksimum suatu session, seaktif apa pun session tersebut. |
| `session.idleTtl` | `'1d'` | Batas waktu diam (idle timeout), diperpanjang oleh aktivitas. `0` mematikannya. |
| `session.touchInterval` | `'1m'` | Seberapa sering aktivitas ditulis ke store paling banyak. Lebih pendek dari `idleTtl`, kecuali bernilai `0`: nilai yang lebih panjang akan gagal saat startup, karena pengguna aktif akan dikeluarkan sebagai tidak aktif. |
| `session.cookie` | `secure: true`, `sameSite: 'lax'`, `path: '/'` | Atribut cookie: `secure`, `sameSite`, `path`, `domain`. `HttpOnly` selalu diatur. |
| `session.trustedOrigins` | tidak ada | Origin lain yang halamannya boleh menggunakan cookie session untuk penulisan dan masuk (sign in). |
| `session.metadata` | tidak ada | Fungsi dari request sign-in yang hasilnya disimpan bersama setiap session baru. Lihat [Biarkan pelanggan mengelola session mereka](/security/authentication#izinkan-pelanggan-mengelola-sesi-mereka). |
| `password.logN` | `17` | Logaritma basis-2 dari biaya scrypt N, bilangan bulat dari 10 hingga 22. `r` (default `8`, hingga 32), `p` (`1`, hingga 16), `keyLength` (`32`) dan `saltLength` (`16`, keduanya dari 16 hingga 64) mengatur parameter lainnya. Sebuah hash dapat menggunakan paling banyak 1 GiB memori (128·N·r byte) dan 16 kali kerja default (N·r·p), sehingga dengan `r` bernilai 8, `logN` berhenti di 20. |
| `accessToken.key` | wajib | Secret HS256 minimal 32 byte, atau kunci privat untuk RS256, ES256, atau EdDSA, sebagai teks PEM atau `KeyObject`. Kunci JWK atau DER gagal saat startup: impor dengan `createPrivateKey()`. Lihat [Terbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile). |
| `accessToken.alg` | dari kunci | Algoritma penandatanganan: HS256 untuk secret, milik kunci itu sendiri untuk kunci privat. |
| `accessToken.issuer`, `audience` | tidak ada | Klaim `iss` dan `aud`, ditulis ke dalam dan diperiksa pada setiap token. |
| `accessToken.ttl` | `'15m'` | Masa aktif access token. |
| `accessToken.kid`, `type` | tidak ada, `JWT` | Header `kid` dan `typ`. |
| `refreshToken` | aktif dengan `accessToken` | `false` hanya menerbitkan access token, tanpa refresh token dan tanpa `RefreshTokenStore`. Lihat [Terbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile). |
| `refreshToken.ttl` | `'30d'` | Masa aktif satu refresh token. |
| `refreshToken.absoluteTtl` | `'90d'` | Masa aktif maksimum keluarga refresh-token, seberapa sering pun berotasi. |
| `mfa.encryption` | wajib | `keys`, daftar kunci AES-256-GCM, yang terbaru lebih dulu, ditambah `migratePlaintext` (default `false`); atau `false` untuk menyimpan secret dalam teks biasa (plaintext). Lihat [Tambahkan autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor). |
| `mfa.issuer` | tidak ada | Nama yang ditampilkan aplikasi autentikator. |
| `mfa.window` | `1` | Langkah 30 detik yang diterima di kedua sisi waktu sekarang, bilangan bulat dari 0 hingga 10. |
| `mfa.maxAttempts` | `5` | Kode gagal yang diizinkan per `lockoutWindow` sebelum setiap kode ditolak, bilangan bulat minimal 1. |
| `mfa.lockoutWindow` | `'15m'` | Jendela waktu penghitungan kode yang gagal. |
| `mfa.recoveryCodes` | `10` | Kode pemulihan per batch, bilangan bulat minimal 1. |
| `mfa.pendingTtl` | `'10m'` | Berapa lama session dapat menunggu faktor keduanya. |
| `emailVerification.url` | wajib | Halaman yang dibuka oleh tautan verifikasi. `ttl` default ke `'24h'`. Lihat [Verifikasi alamat email](/security/authentication#verifikasi-alamat-email). |
| `passwordReset.url` | wajib | Halaman yang dibuka oleh tautan reset. `ttl` default ke `'1h'`. Lihat [Reset kata sandi yang terlupa](/security/authentication#atur-ulang-kata-sandi-yang-terlupa). |
| `passwordReset.code` | mati | `true` mengirim kode melalui email bersama setiap tautan reset. Sebuah objek mengatur `length`, `maxAttempts`, dan `maxPerEmail`, dengan rentang dan default dari `magicLink.code`. Lihat [Tambahkan kode ke email reset kata sandi](/security/authentication#tambahkan-kode-ke-email-reset-kata-sandi). |
| `passwordReset.bindToBrowser` | `true` | Dengan `code`, terima kode hanya di browser yang memintanya. Tautan tidak terikat. |
| `passwordReset.cookie` | `secure: true` | Atribut dari cookie transaksi `__Host-password_reset_tx`. |
| `magicLink.url` | wajib | Halaman yang dibuka oleh magic link. `ttl` default ke `'15m'`. Lihat [Tambahkan sign-in magic-link](/security/authentication#tambahkan-sign-in-dengan-magic-link). |
| `magicLink.bindToBrowser` | `true` | Terima tautan hanya di browser yang memintanya. |
| `magicLink.cookie` | `secure: true` | Atribut dari cookie transaksi `__Host-magic_link_tx`. |
| `magicLink.code` | mati | `true` mengirim kode melalui email bersama setiap tautan. Sebuah objek mengatur `length` (`6`, dari 6 hingga 10 digit), `maxAttempts` (`5` tebakan per kode), dan `maxPerEmail` (`3` kode yang menunggu per alamat). Lihat [Tambahkan kode sign-in ke email magic-link](/security/authentication#tambahkan-kode-masuk-ke-email-magic-link). |
| `handoff.redirectUris` | wajib | URL callback tempat sign-in dapat diserahkan, dicocokkan secara persis: `https:`, `http:` pada alamat loopback, atau skema aplikasi Anda. Membutuhkan `accessToken`. Lihat [Serahkan magic link ke aplikasi seluler](/security/authentication#serahkan-magic-link-ke-aplikasi-seluler). |
| `handoff.ttl` | `'5m'` | Masa aktif kode handoff. |
| `oidc.callbackUrl` | wajib | URL callback publik, dengan `:provider` sebagai pengganti nama provider, atau fungsi dari request yang mengembalikannya. Lihat [Tambahkan "Masuk dengan Google"](/security/authentication#tambahkan-sign-in-with-google). |
| `oidc.providers` | wajib | Konfigurasi provider berdasarkan nama, seperti `google()`, `github()`, dan `microsoft()`, yang juga menerima id `tenant` direktori, atau fungsi dari nama yang mengembalikannya. Lihat [Tambahkan "Masuk dengan Google"](/security/authentication#tambahkan-sign-in-with-google). |
| `oidc.redirectAfterLogin` | `/` | Halaman tujuan saat login tidak memiliki `redirectTo`. |
| `oidc.transactionTtl` | `'10m'` | Berapa lama proses login dapat berlangsung antara redirect dan callback. |
| `oidc.cookie` | `secure: true` | Atribut dari cookie transaksi `__Host-oidc_tx`. |
| `oidc.discoveryTtl`, `clockTolerance` | `'1h'`, `'30s'` | Berapa lama dokumen discovery dipercaya, dan kelonggaran waktu untuk klaim waktu ID token. |
| `passkey.rpId`, `rpName` | wajib | Domain situs tempat passkey terikat, dan nama yang ditampilkan perangkat. Lihat [Tambahkan sign-in passkey](/security/authentication#tambahkan-sign-in-dengan-passkey). |
| `passkey.origins` | wajib | Origin yang halamannya boleh mendaftarkan passkey dan masuk dengannya. |
| `passkey.timeout` | `'5m'` | Berapa lama challenge bertahan, dan batas waktu browser. |
| `passkey.userVerification` | `'required'` | Apakah perangkat harus memverifikasi pelanggan (sidik jari, wajah, PIN). `'preferred'` juga menerima perangkat yang hanya memeriksa bahwa seseorang hadir. |
| `passkey.bindToBrowser` | `true` | Terima sign-in hanya di browser yang meminta opsinya. |
| `passkey.cookie` | `secure: true` | Atribut dari cookie transaksi `__Host-passkey_tx`. |

Fitur `emailVerification`, `passwordReset`, `magicLink`, dan `oidc` juga memerlukan handler terdaftar dengan nama yang sama; salah satu tanpa yang lainnya akan gagal saat startup. Begitu pula nilai di luar rentang di atas, termasuk `NaN` yang dihasilkan `Number()` dari variabel lingkungan yang tidak diatur.

##### Opsi route

`@Authenticate()` menerima opsi-opsi ini, pada class atau method:

| Opsi | Deskripsi |
| --- | --- |
| `optional` | Izinkan pemanggil anonim untuk lewat, dengan `null` sebagai pengguna. Kredensial yang salah tetap mendapatkan 401. |
| `mfa` | Wajibkan faktor kedua yang terverifikasi: session terverifikasi, atau JWT yang `amr`-nya berisi `mfa`, `otp`, atau `hwk`. Kunci API tidak pernah memenuhinya. Lihat [Tambahkan autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor). |
| `verifiedEmail` | Wajibkan alamat email yang terverifikasi, atau balas 403 dengan `email_unverified`. Lihat [Baca pengguna saat ini](/security/authentication#membaca-pengguna-saat-ini). |
| `providers` | Hanya class provider ini, atau subclass-nya, yang boleh mengautentikasi route. |

##### Kunci API

`ApiKeyProvider` menerima opsi-opsi ini di `super()`. Lihat [Terbitkan kunci API untuk mitra](/security/authentication#terbitkan-api-key-untuk-mitra).

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `prefix` | wajib | Mengawali setiap kunci, seperti pada `cat_<id>_<secret>`: 1 hingga 16 huruf kecil dan angka, dimulai dengan huruf. |
| `realm` | `api` | Realm pada challenge `WWW-Authenticate`. |

Subclass Anda mengimplementasikan `findKey(id)`, yang mengembalikan `hash` yang tersimpan dari kunci, `user`, dan `expiresAt`, atau `null` untuk kunci yang tidak ada, telah dicabut, atau pemiliknya sudah tidak ada. `generate()` mengembalikan kunci baru sebagai `key`, yang ditampilkan sekali, beserta `id` dan `hash` untuk disimpan. Untuk request yang dibuat dengan kunci, session-nya adalah `keyId` dan `expiresAt` milik kunci tersebut, dengan `method` diatur ke `api-key`.

##### Event

`AuthenticationEvents` memublikasikan setiap event pada observable `events$`-nya, dan pada channel diagnostik `nestjs:authentication:<type>`, seperti `nestjs:authentication:sign-in`.

| Tipe | Payload | Kapan |
| --- | --- | --- |
| `sign-in` | `userId`, `sessionId` atau `tokenFamilyId`, `method`, `mfa`, `metadata` | `SignInService.signIn()` atau `TokenService.issue()` memasukkan pengguna |
| `sign-out` | `userId`, `sessionId`, `tokenFamilyId` atau `everywhere` | Sebuah session, keluarga refresh-token, atau semuanya berakhir |
| `mfa-verified` | `userId`, `method` (`totp` atau `recovery-code`) | Sebuah kode diterima |
| `mfa-failed` | `userId`, `method`, `failures`, `locked` | Sebuah kode ditolak, termasuk selama penguncian (lockout) |
| `mfa-enabled` | `userId`, `replaced` | Sebuah autentikator dikonfirmasi |
| `mfa-disabled` | `userId` | Autentikator dan kode pemulihan dihapus |
| `recovery-codes-generated` | `userId`, `count` | Batch kode pemulihan baru menggantikan yang lama |
| `refresh-token-reused` | `userId`, `tokenFamilyId` | Refresh token yang sudah terpakai digunakan kembali, dan keluarganya dicabut |
| `password-reset-requested` | `email`, `userId` (tidak ada untuk alamat yang tidak dikenal) | Seseorang meminta tautan reset |
| `password-reset` | `userId` | Tautan reset, atau kode yang dikirim bersamanya, mengatur kata sandi baru |
| `password-reset-refused` | `reason` (`not-this-browser`, `unknown`, `expired`, `code`, `locked` atau `refused`), `email` | Kode reset tidak mengatur kata sandi. Tautan yang ditolak tidak memiliki event |
| `email-verified` | `userId`, `email` | Tautan verifikasi digunakan |
| `magic-link-refused` | `reason` (`not-this-browser`, `unknown`, `expired`, `refused`, dan untuk kode juga `code` atau `locked`), `email` | Magic link, atau kode yang dikirim bersamanya, tidak memasukkan siapa pun |
| `handoff-refused` | `reason` (`unknown`, `expired` atau `verifier`), `userId` | Kode handoff tidak menerbitkan token |
| `session-touch-failed` | `userId`, `sessionId`, `error` | `SessionStore.touchSession()` gagal; request tetap dilanjutkan, dan batas waktu diam session tidak berubah |
| `passkey-refused` | `reason` (`browser`, `challenge`, `origin`, `signature`, `counter`, `refused` dan lainnya) | Passkey tidak memasukkan siapa pun, atau tidak membuktikan apa pun |

##### Error

`AuthenticationError` adalah base class dari error package ini. Class ini membawa `status`, serta secara opsional `code`, `details`, dan `challenge` (header `WWW-Authenticate`). Saat dilempar dari sebuah handler atau apa pun yang dipanggilnya, error ini menjadi HTTP exception milik Nest sendiri, `UNAUTHENTICATED` GraphQL, `WsException`, atau `RpcException`. `code`-nya menjadi `errorCode` milik Nest. Pada HTTP dan GraphQL, nilai ini ditetapkan pada exception, sehingga exception filter membaca `exception.errorCode`, dan Nest menempatkannya di body, atau di `extensions.originalError` untuk GraphQL. Payload ws dan rpc membawa key `errorCode` yang sama. Penolakan yang disertai pesan juga mengirimkan code tersebut sebagai `error`, seperti biasa. `details`, sebuah plain object, dikirim sebagai `details` apa adanya; tidak ada bagian lain dari error (`cause`, stack) yang sampai ke klien. Sebagai contoh, `new AuthenticationError('Too many attempts', options)` dengan `too_many_attempts` sebagai `code` dan `retryAfter: 30` pada `details` menjawab:

```json
{"message":"Too many attempts","error":"too_many_attempts","statusCode":401,"errorCode":"too_many_attempts","details":{"retryAfter":30}}
```

| Error | Status | `errorCode` | `error` | Kapan |
| --- | --- | --- | --- | --- |
| `AuthenticationError` | 401 | `code`-nya, jika ada | `code`-nya; selain itu `Unauthorized` jika ada pesan, kosong jika tidak | Kredensial tidak valid, atau `requireUser()` tanpa pengguna (tanpa pesan, tanpa code) |
| `JwtError` | 401 | tidak ada | `Unauthorized` | Token tidak valid formatnya, tanda tangannya salah, kedaluwarsa, atau ditujukan untuk issuer atau audience lain |
| `RefreshTokenError` | 401 | tidak ada | `Unauthorized` | Refresh token tidak valid, kedaluwarsa, atau digunakan kembali; `reason` menyebutkan penyebabnya |
| `MagicLinkError` | 401 | `not_this_browser` | `not_this_browser` | Magic link dibuka, atau kodenya dimasukkan, di peramban lain selain peramban yang memintanya, atau setelah peramban tersebut meminta lima link yang lebih baru |
| `PasswordResetError` | 401 | `not_this_browser` | `not_this_browser` | Kode reset kata sandi dimasukkan di peramban yang tidak menyimpan transaction cookie reset |
| `MfaAlreadyEnrolledError` | 409 | tidak ada | `Conflict` | `enroll()` tanpa `replace: true` untuk pengguna yang sudah memiliki authenticator terkonfirmasi |
| `PasskeyError` | 401 | `passkey_refused` | `passkey_refused` | `verifyRegistration()` menolak passkey baru; `reason` menyebutkan alasannya |

Ketika tidak ada provider yang mengenali kredensial apa pun, guard menjawab 401 dengan `missing_credentials`, dan tanpa `error`:

```json
{"message":"Unauthorized","statusCode":401,"errorCode":"missing_credentials"}
```

Hal itu mencakup request tanpa kredensial, session cookie yang usang atau tidak dikenal (yang dianggap tidak ada, sehingga route opsional tetap berfungsi), dan kredensial yang tidak diterima oleh `providers` milik suatu route. Guard dan `TokenService.issue()` juga menjawab 401 dengan `mfa_required` selama faktor kedua belum terpenuhi, dan 403 dengan `email_unverified` pada route `verifiedEmail`, masing-masing sebagai `errorCode` maupun `error`. Route OIDC menjawab 400 untuk callback yang tidak valid atau dipalsukan, 401 ketika jawaban provider gagal diverifikasi atau alur penautan tidak memiliki sesi yang sudah masuk, 403 ketika resolver menolak akun atau alur penautan dimulai dari situs lain, 404 untuk nama provider yang tidak dikonfigurasi, dan 502 ketika provider tidak dapat dijangkau atau salah dikonfigurasi, seperti endpoint yang bukan https atau key set yang tidak dapat dimuat. `SignInService.signIn()` dan `MagicLinkService.create()` menjawab 403 untuk request yang dikirim dari origin lain, begitu juga `PasswordResetService.request()` selama kode reset terikat pada peramban.
