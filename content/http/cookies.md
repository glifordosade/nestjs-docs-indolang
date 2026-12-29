### Cookie

**HTTP cookie** adalah sepotong kecil data yang disimpan oleh browser pengguna. Cookie dirancang sebagai mekanisme yang andal bagi situs web untuk mengingat informasi stateful. Ketika pengguna mengunjungi situs web tersebut lagi, browser secara otomatis mengirimkan cookie bersama request.

Mulai dari NestJS v12.1, Nest mendukung cookie secara bawaan. API yang sama berfungsi di setiap HTTP adapter (Express, Fastify, atau adapter Anda sendiri yang memperluas `AbstractHttpAdapter`), dan tidak diperlukan package tambahan:

- decorator parameter `@Cookies()` dan `@SignedCookies()` membaca cookie yang dikirim bersama request
- method `setCookie()` dan `clearCookie()` milik HTTP adapter menulis header response `Set-Cookie`
- opsi aplikasi `cookies` mengaktifkan cookie bertanda tangan (signed cookie), dengan dukungan untuk rotasi secret

Aplikasi yang sudah menggunakan `cookie-parser` atau `@fastify/cookie` tetap berfungsi tanpa perubahan. Lihat [Menggunakan cookie-parser atau @fastify/cookie](#menggunakan-cookie-parser-atau-fastifycookie) untuk mempelajari bagaimana kedua pendekatan tersebut berinteraksi.

#### Membaca cookie

Gunakan decorator `@Cookies()` untuk mengekstrak cookie dari request yang masuk. Teruskan nama cookie untuk mengekstrak satu cookie, atau abaikan untuk mendapatkan semua cookie sebagai objek dengan kunci berupa nama cookie.

```typescript
import { Controller, Cookies, Get } from '@nestjs/common';

@Controller('preferences')
export class PreferencesController {
  @Get()
  findAll(@Cookies() cookies: Record<string, string>) {
    return cookies;
  }

  @Get('theme')
  findTheme(@Cookies('theme') theme?: string) {
    return theme ?? 'light';
  }
}
```

> info **Petunjuk** Impor decorator `@Cookies()` dari package `@nestjs/common`.

Cookie bernama yang tidak dikirim akan bernilai `undefined`. Nest mem-parse header `Cookie` hanya ketika sebuah parameter meminta cookie, dan paling banyak sekali per request. Nilainya di-decode menggunakan percent-decoding, dan ketika nama yang sama muncul lebih dari sekali, kemunculan pertama yang digunakan (browser mengirimkan cookie dengan path paling spesifik terlebih dahulu).

Seperti halnya `@Query()` atau `@Param()`, Anda dapat meneruskan [pipe](/pipes) setelah nama cookie:

```typescript
@Get('cart')
findCart(@Cookies('cartSize', ParseIntPipe) cartSize: number) {
  return { cartSize };
}
```

Dengan menerapkan ini, cookie `cartSize=abc` akan menghasilkan response `400 Bad Request`, begitu juga cookie yang tidak ada, kecuali Anda mengaktifkan opsi `optional` pada pipe tersebut.

> info **Petunjuk** Pipe menerima parameter cookie dengan property `type` dari `ArgumentMetadata` diatur ke `'custom'`. Akibatnya, `ValidationPipe` global melewatinya kecuali Anda mengaktifkan opsi `validateCustomDecorators`.

> warning **Peringatan** `@Cookies()` tidak memverifikasi tanda tangan. Nilainya berasal langsung dari klien dan mungkin telah diubah, jadi baca nilai apa pun yang perlu Anda percayai menggunakan `@SignedCookies()` sebagai gantinya (lihat [Menandatangani cookie](#menandatangani-cookie)).

#### Mengatur dan menghapus cookie

Cookie ditulis melalui HTTP adapter, yang mengekspos dua method untuk tujuan ini:

- `setCookie(response, name, value, options?)` menambahkan header `Set-Cookie` ke response
- `clearCookie(response, name, options?)` menambahkan header `Set-Cookie` yang langsung mengakhiri masa berlaku cookie

Kedua method tersebut menerima objek response native sebagai argumen pertamanya. Di dalam route handler, injeksikan `HttpAdapterHost` (lihat [HTTP adapter](/faq/http-adapter)) dan dapatkan objek response dengan decorator `@Res()`, dengan opsi `passthrough` diaktifkan:

```typescript
import { Body, Controller, Delete, Put, Res } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

@Controller('preferences')
export class PreferencesController {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  @Put('theme')
  setTheme(
    @Body('theme') theme: string,
    @Res({ passthrough: true }) res: unknown,
  ) {
    this.adapterHost.httpAdapter.setCookie(res, 'theme', theme, {
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365, // one year, in seconds
    });
  }

  @Delete('theme')
  resetTheme(@Res({ passthrough: true }) res: unknown) {
    this.adapterHost.httpAdapter.clearCookie(res, 'theme');
  }
}
```

> warning **Peringatan** Untuk menyerahkan logika penanganan response ke framework, atur opsi `passthrough` ke `true`, seperti yang ditunjukkan di atas. Lihat bagian [pendekatan spesifik library](/controllers#pendekatan-khusus-library) pada bab Controller untuk detailnya.

Controller tidak pernah perlu mengetahui tipe objek response: `setCookie()` menerima apa pun yang disediakan oleh platform yang mendasarinya (Express `Response`, `FastifyReply`, dan sebagainya), sehingga kode tetap independen dari platform. Setiap pemanggilan menambahkan header `Set-Cookie` miliknya sendiri, sehingga semua cookie yang diatur saat menangani request akan dikirim, di setiap platform. Karena method ini hanya membutuhkan objek response, Anda juga dapat memanggilnya dari guard atau interceptor, menggunakan `context.switchToHttp().getResponse()`.

> info **Petunjuk** `setCookie()` dan `clearCookie()` adalah anggota opsional dari interface `HttpServer`. `AbstractHttpAdapter` mengimplementasikannya sekali, di atas method `appendHeader()`, sehingga setiap adapter yang memperluasnya (termasuk `ExpressAdapter` dan `FastifyAdapter`) mendukungnya.

Nilai cookie harus berupa string. Nilai ini selalu di-encode dengan percent-encoding menggunakan `encodeURIComponent()` (dan di-decode kembali oleh `@Cookies()`), sehingga string apa pun aman untuk disimpan. Konversikan tipe lain sendiri, misalnya dengan `JSON.stringify()`.

Argumen `options` (interface `CookieSerializeOptions`, diekspor dari `@nestjs/common`) menerima atribut berikut:

| Opsi | Deskripsi | Nilai bawaan |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `path` | Atribut `Path`. | `'/'` |
| `domain` | Atribut `Domain`. Harus berupa nama host yang valid, opsional dengan titik di awal. Jika tidak ditentukan, cookie hanya berlaku untuk host tersebut (host-only). | tidak disetel |
| `maxAge` | Atribut `Max-Age`, dalam **detik**. Harus berupa integer. | tidak disetel |
| `expires` | Atribut `Expires`, sebagai `Date`. Browser memprioritaskan `maxAge` jika keduanya disetel. | tidak disetel |
| `httpOnly` | Atribut `HttpOnly`. Menyembunyikan cookie dari JavaScript sisi klien. | `false` |
| `secure` | Atribut `Secure`. Browser hanya mengirim cookie melalui HTTPS. | `false` |
| `sameSite` | Atribut `SameSite`: `'strict'`, `'lax'` atau `'none'`. `'none'` memerlukan `secure: true`. | tidak disetel |
| `partitioned` | Atribut `Partitioned` (CHIPS). Memerlukan `secure: true`. | `false` |
| `priority` | Atribut `Priority` (non-standar, didukung oleh Chromium): `'low'`, `'medium'` atau `'high'`. | tidak disetel |
| `signed` | Menandatangani nilai menggunakan secret pertama yang dikonfigurasi. Lihat [Menandatangani cookie](#menandatangani-cookie). | `false` |

Selain `path`, tidak ada atribut yang memiliki nilai bawaan, termasuk `httpOnly`, yang sesuai dengan perilaku Express dan `@fastify/cookie`. Untuk cookie yang membawa kredensial atau pengidentifikasi sesi, setel `httpOnly`, `secure`, dan `sameSite` secara eksplisit.

> warning **Peringatan** `maxAge` dinyatakan dalam **detik**, seperti dalam RFC 6265 dan `@fastify/cookie`. Method `res.cookie()` milik Express menerima `maxAge` dalam **milidetik**, sehingga nilai yang dibawa langsung tanpa diubah akan membuat cookie bertahan 1000 kali lebih lama. Untuk satu hari, teruskan `60 * 60 * 24`.

`clearCookie()` menulis cookie kosong dengan `Max-Age=0` dan tanggal `Expires` di masa lalu. Browser hanya menghapus cookie jika `path` dan `domain` cocok dengan nilai saat cookie tersebut disetel, jadi teruskan nilai yang sama ke kedua method. Karena `path` secara bawaan bernilai `/` pada keduanya, `clearCookie(res, 'theme')` akan menghapus cookie yang disetel dengan `setCookie(res, 'theme', value)`. Opsi `maxAge`, `expires`, dan `signed` diabaikan oleh `clearCookie()`.

#### Menandatangani cookie

Cookie yang ditandatangani (signed cookie) membawa tanda tangan HMAC di samping nilainya, yang memungkinkan server mendeteksi apakah klien telah memanipulasinya. Untuk mengaktifkan penandatanganan, teruskan sebuah secret melalui opsi `cookies` pada method `NestFactory.create()`:

```typescript
// main.ts
const app = await NestFactory.create(AppModule, {
  cookies: {
    secret: process.env.COOKIE_SECRET,
  },
});
```

Kemudian, setel cookie dengan opsi `signed` dan baca kembali menggunakan decorator `@SignedCookies()`:

```typescript
import {
  Body,
  Controller,
  Get,
  Post,
  Res,
  SignedCookies,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly authService: AuthService,
  ) {}

  @Post('login')
  async signIn(
    @Body() signInDto: SignInDto,
    @Res({ passthrough: true }) res: unknown,
  ) {
    const user = await this.authService.signIn(signInDto);
    this.adapterHost.httpAdapter.setCookie(res, 'uid', String(user.id), {
      signed: true,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60, // one hour, in seconds
    });
  }

  @Get('profile')
  getProfile(@SignedCookies('uid') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.authService.findProfile(userId);
  }

  @Post('logout')
  signOut(@Res({ passthrough: true }) res: unknown) {
    this.adapterHost.httpAdapter.clearCookie(res, 'uid');
  }
}
```

> info **Petunjuk** Impor decorator `@SignedCookies()` dari package `@nestjs/common`.

`@SignedCookies('uid')` menghasilkan nilai asli yang belum ditandatangani jika tanda tangannya berhasil diverifikasi. Jika cookie tidak ada, tidak ditandatangani, dimanipulasi, atau ditandatangani dengan secret yang tidak dikonfigurasi, hasilnya adalah `undefined`. Jika dipanggil tanpa nama, `@SignedCookies()` mengembalikan sebuah objek yang hanya berisi cookie yang tanda tangannya berhasil diverifikasi. Seperti `@Cookies()`, decorator ini menerima pipe setelah nama cookie.

> warning **Peringatan** Tanda tangan tidak pernah kedaluwarsa. Server menerima nilai yang ditandatangani selama secret-nya masih dikonfigurasi: `maxAge` dan `clearCookie()` hanya memengaruhi browser, sehingga cookie `uid` yang disalin tetap berfungsi setelah pengguna keluar (sign out). Untuk mengakhiri sesi di server, simpan ID sesi acak di dalam cookie dan simpan sesi beserta masa kedaluwarsanya di server.

Penandatanganan akan langsung gagal dengan error jika tidak ada secret yang dikonfigurasi: `setCookie()` dengan opsi `signed` akan melempar error, begitu juga saat me-resolve parameter `@SignedCookies()` (kecuali `cookie-parser` menyediakan signed cookie, lihat [di bawah](#menggunakan-cookie-parser-atau-fastifycookie)), yang menghasilkan response `500 Internal Server Error` alih-alih membaca setiap signed cookie secara diam-diam sebagai `undefined`. Secret kosong (string kosong, array kosong, atau array dengan elemen kosong) akan melempar error saat aplikasi dibuat.

> warning **Peringatan** Nilai `secret` berupa `undefined`, misalnya karena environment variable belum disetel, dianggap sama seperti tidak ada secret sama sekali. Aplikasi tetap berjalan, dan error baru muncul saat sebuah request menyetel atau membaca signed cookie. Validasi konfigurasi Anda saat startup, misalnya seperti yang dijelaskan pada bab [Konfigurasi](/application/configuration#validasi-schema).

> warning **Peringatan** Penandatanganan melindungi integritas cookie, bukan kerahasiaannya: nilainya disimpan dalam teks biasa (plain text) dan klien dapat membacanya. Jangan simpan data sensitif di dalam signed cookie. Perlu dicatat juga bahwa, seperti pada package `cookie-signature`, nama cookie bukan merupakan bagian dari data yang ditandatangani, sehingga nilai yang ditandatangani untuk satu cookie juga akan lolos verifikasi ketika klien mengirimkannya dengan nama lain. Oleh karena itu, jangan menandatangani nilai yang dipilih oleh klien (seperti tema atau URL pengalihan) menggunakan secret yang sama dengan cookie yang mengidentifikasi pengguna.

##### Merotasi secret

Untuk mengganti secret tanpa membuat cookie yang ditandatangani dengannya menjadi tidak valid, teruskan array secret. Nest menandatangani cookie baru menggunakan secret pertama dan memverifikasi cookie yang masuk terhadap seluruh secret tersebut:

```typescript
// main.ts
const app = await NestFactory.create(AppModule, {
  cookies: {
    // Signs with the first secret, verifies with all of them.
    secret: ['current-secret', 'previous-secret'],
  },
});
```

Untuk melakukan rotasi, tambahkan secret baru di awal array, lalu hapus secret sebelumnya setelah seluruh cookie yang ditandatangani dengannya kedaluwarsa. Tanda tangan dibandingkan dalam waktu konstan (constant time) dan terhadap setiap secret, sehingga waktu response tidak membocorkan secret mana yang cocok.

##### Format tanda tangan

Nest menandatangani cookie dengan format dari package `cookie-signature`, yang juga digunakan oleh `cookie-parser` dan `express-session`: awalan `s:`, diikuti oleh nilai, tanda titik, dan digest HMAC-SHA256 dari nilai tersebut dalam base64 tanpa padding. Hasilnya:

- cookie yang ditandatangani dengan secret yang sama oleh Express (opsi `signed` pada `res.cookie()`), `cookie-parser`, atau `express-session` tetap lolos verifikasi setelah Anda beralih ke API bawaan, dan `cookie-parser` dapat memverifikasi cookie yang ditandatangani oleh Nest
- nilai yang ditandatangani oleh `@fastify/cookie`, yang menghilangkan awalan `s:`, juga lolos verifikasi. Arah sebaliknya tidak berlaku: method `unsignCookie()` milik `@fastify/cookie` tidak dapat memverifikasi cookie yang ditandatangani oleh Nest karena adanya awalan `s:`

#### Nama dan atribut yang tidak valid

`setCookie()` dan `clearCookie()` menolak input yang tidak valid alih-alih melakukan escape, sehingga baik nama cookie maupun atributnya tidak dapat menyuntikkan atribut atau header tambahan melalui karakter `;`, CR, atau LF. Keduanya akan melempar `TypeError` ketika:

- nama bukan token RFC 7230 yang valid (misalnya mengandung spasi, `;`, `=`, atau karakter kontrol)
- `path` mengandung `;` atau karakter di luar printable ASCII
- `domain` bukan nama host yang valid (titik di awal diperbolehkan)
- `maxAge` bukan integer, atau `expires` bukan `Date` yang valid
- `sameSite` atau `priority` bukan salah satu nilai yang diperbolehkan
- `sameSite` bernilai `'none'`, atau `partitioned` bernilai `true`, sementara `secure` bukan `true`. Browser akan membuang cookie seperti ini secara diam-diam, sehingga Nest melaporkan kesalahan tersebut sebagai gantinya
- nilainya bukan string

Isi nilai tidak pernah ditolak: karena di-encode dengan percent-encoding, karakter `;`, CR, atau LF di dalam nilai akan berubah menjadi `%3B`, `%0D`, atau `%0A`.

Error ini bukan pengecualian HTTP, sehingga ketika dilempar dari sebuah route handler, klien akan menerima response `500 Internal Server Error`. Jika nama cookie atau atribut berasal dari input pengguna, validasi terlebih dahulu sebelum memanggil `setCookie()`.

> info **Petunjuk** Nest tidak memberlakukan aturan awalan nama cookie `__Host-` dan `__Secure-`. Jika Anda menggunakannya, setel sendiri atribut yang diwajibkan: `secure: true` untuk keduanya, ditambah `path: '/'` dan tanpa `domain` untuk `__Host-`.

#### Menggunakan cookie-parser atau @fastify/cookie

Sebelum dukungan bawaan tersedia, membaca cookie memerlukan middleware `cookie-parser` (Express) atau plugin `@fastify/cookie` (Fastify). Aplikasi yang menggunakannya tetap berfungsi, dan decorator bawaan bekerja sama dengan keduanya:

- `@Cookies()` mengembalikan `req.cookies` apa adanya setiap kali middleware atau plugin telah mengisinya, dan hanya mem-parse header `Cookie` sendiri jika belum diisi. Dengan demikian, perilaku package tersebut tetap terbawa. Misalnya, `cookie-parser` memindahkan signed cookie dari `req.cookies` ke `req.signedCookies` saat diberi secret, dan mengubah cookie JSON berawalan `j:` menjadi objek.
- Saat opsi aplikasi `cookies.secret` disetel, `@SignedCookies()` selalu memverifikasi header `Cookie` mentah terhadap secret Nest dan mengabaikan `req.signedCookies`. Konfigurasikan secret (atau beberapa secret) yang sama dengan middleware Anda agar cookie yang ditandatanganinya tetap lolos verifikasi.
- Tanpa opsi `cookies.secret`, `@SignedCookies()` akan kembali menggunakan objek `req.signedCookies` yang diisi oleh `cookie-parser` (jika diberi secret), dan memperlakukan cookie yang ditandai tidak valid sebagai cookie yang tidak ada. `@fastify/cookie` tidak mengisi `req.signedCookies`, sehingga pada Fastify, `@SignedCookies()` memerlukan opsi `cookies.secret`.

Nest tidak pernah mengisi `req.cookies` sendiri. Jika Anda menghapus `cookie-parser` atau `@fastify/cookie`, ganti setiap kode yang membaca `request.cookies` (atau memanggil `reply.setCookie()`) dengan decorator bawaan dan method adapter. Demikian pula, jika aplikasi Anda mendefinisikan decorator `@Cookies()` sendiri menggunakan `createParamDecorator()`, Anda dapat menggantinya dengan decorator bawaan. Saat mengganti pemanggilan `res.cookie()` dengan `setCookie()`, ingat untuk mengonversi `maxAge` dari milidetik ke detik.

##### Express (cookie-parser)

Pertama, instal package [cookie-parser](https://github.com/expressjs/cookie-parser) (dan definisi tipenya, untuk pengguna TypeScript):

```shell
$ npm i cookie-parser
$ npm i -D @types/cookie-parser
```

Setelah instalasi selesai, terapkan middleware `cookie-parser` secara global (misalnya di dalam berkas `main.ts` Anda):

```typescript
import cookieParser from 'cookie-parser';
// somewhere in your initialization file
app.use(cookieParser('my-secret'));
```

Argumen pertama adalah secret opsional (atau array secret) yang digunakan untuk memverifikasi signed cookie. Middleware ini mem-parse header `Cookie` dan mengekspos cookie sebagai `req.cookies` serta, jika secret diberikan, signed cookie yang telah terverifikasi sebagai `req.signedCookies` (signed cookie yang gagal diverifikasi memiliki nilai `false`). Lihat [repositori cookie-parser](https://github.com/expressjs/cookie-parser) untuk opsi lainnya.

Setelah ini terpasang, Anda dapat membaca cookie dengan decorator `@Cookies()` dan `@SignedCookies()`, atau dari objek request:

```typescript
@Get()
findAll(@Req() request: Request) {
  console.log(request.cookies); // or "request.cookies['cookieKey']"
  // or console.log(request.signedCookies);
}
```

Untuk melampirkan cookie ke response keluar, gunakan method `setCookie()` milik adapter atau method `Response#cookie()`:

```typescript
@Get()
findAll(@Res({ passthrough: true }) response: Response) {
  response.cookie('key', 'value');
}
```

> info **Petunjuk** Impor decorator `@Req()` dan `@Res()` dari package `@nestjs/common`, serta `Request` dan `Response` dari package `express`.

##### Fastify (@fastify/cookie)

Pertama, instal package yang diperlukan:

```shell
$ npm i @fastify/cookie
```

Setelah instalasi selesai, daftarkan plugin `@fastify/cookie`:

```typescript
import fastifyCookie from '@fastify/cookie';

// somewhere in your initialization file
const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
await app.register(fastifyCookie, {
  secret: 'my-secret', // for cookies signature
});
```

Setelah ini terpasang, Anda dapat membaca cookie dengan decorator `@Cookies()`, atau dari objek request:

```typescript
@Get()
findAll(@Req() request: FastifyRequest) {
  console.log(request.cookies); // or "request.cookies['cookieKey']"
}
```

Untuk melampirkan cookie ke response keluar, gunakan method `setCookie()` milik adapter atau method `FastifyReply#setCookie()` (lihat [dokumentasi @fastify/cookie tentang pengiriman cookie](https://github.com/fastify/fastify-cookie#sending)):

```typescript
@Get()
findAll(@Res({ passthrough: true }) response: FastifyReply) {
  response.setCookie('key', 'value');
}
```

> info **Petunjuk** Impor decorator `@Req()` dan `@Res()` dari package `@nestjs/common`, serta `FastifyRequest` dan `FastifyReply` dari package `fastify`.
