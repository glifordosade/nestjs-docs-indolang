### Perlindungan CSRF

Cross-site request forgery (CSRF atau XSRF) adalah serangan di mana situs berbahaya membuat browser pengguna mengirim request pengubah state yang tidak diinginkan ke aplikasi Anda. Karena browser melampirkan cookie pengguna pada request tersebut, aplikasi memperlakukannya seolah-olah pengguna telah mengirimkannya dengan sengaja.

Mulai dari NestJS v12.1, Nest memiliki perlindungan CSRF bawaan. Fitur ini bekerja dengan cara yang sama pada Express, Fastify, dan [Node adapter](/http/performance#node-adapter), serta tidak memerlukan package tambahan, cookie, session, atau perubahan pada kode client Anda.

#### Cara kerjanya

Browser modern memberi tahu server dari mana setiap request berasal. Mereka mengirimkan header [`Sec-Fetch-Site`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Sec-Fetch-Site) (bagian dari Fetch Metadata), yang bernilai `same-origin` ketika salah satu halaman Anda sendiri yang membuat request, dan `same-site` atau `cross-site` ketika situs lain yang melakukannya. Mereka juga mengirimkan header `Origin` pada request cross-origin. Perlindungan bawaan menolak request pengubah state yang dilaporkan browser sebagai cross-origin, mengikuti algoritma [`CrossOriginProtection`](https://pkg.go.dev/net/http#CrossOriginProtection) dari Go 1.25.

Secara rinci, setiap request diperiksa sebagai berikut:

1. Request `GET`, `HEAD`, dan `OPTIONS` selalu diizinkan.
2. Jika request memiliki header `Sec-Fetch-Site`, nilai `same-origin` dan `none` (navigasi yang dimulai pengguna, seperti membuka bookmark) diizinkan. Nilai lainnya, termasuk `same-site`, ditolak.
3. Jika request tidak memiliki header `Sec-Fetch-Site` maupun `Origin`, request tersebut diizinkan karena tidak berasal dari browser.
4. Selain itu, host dari header `Origin` harus cocok dengan header `Host` milik request (`:authority` pada HTTP/2). Perbandingan tidak peka huruf besar/kecil (case-insensitive) dan mengabaikan port default dari skema, sehingga `https://example.com` cocok dengan `example.com:443`. Header `X-Forwarded-Host` diabaikan.

Request yang seharusnya ditolak tetap diizinkan apabila cocok dengan [route yang dikecualikan](/security/csrf#mengecualikan-route), atau ketika nilai `Origin`-nya termasuk dalam [origin tepercaya](/security/csrf#origin-tepercaya).

#### Memulai

Untuk mengaktifkan perlindungan ini, panggil method `enableCsrfProtection()` pada objek aplikasi Nest:

```typescript
// main.ts
const app = await NestFactory.create(AppModule);
app.enableCsrfProtection();
await app.listen(process.env.PORT ?? 3000);
```

Pemeriksaan berjalan untuk setiap request, termasuk request ke route yang tidak ada, sebelum middleware Nest, parsing body, guard, interceptor, dan route handler. Aturan berikut berlaku:

- Panggil `enableCsrfProtection()` sebelum `app.init()` atau `app.listen()`. Memanggilnya setelah itu, atau memanggilnya dua kali, akan melempar error.
- Opsi divalidasi saat Anda memanggil method tersebut, sehingga konfigurasi yang salah akan gagal saat startup. Misalnya, opsi yang salah ketik akan melempar `Invalid CSRF protection options: unknown option "trustedOrigin" (expected "trustedOrigins", "exclude").`
- Pemeriksaan didaftarkan sebagai middleware tingkat framework (Express dan Node adapter) atau hook `onRequest` (Fastify) pada titik tempat Anda memanggil method tersebut. Middleware yang didaftarkan dengan `app.use()` sebelum pemanggilan itu akan berjalan lebih dulu, jadi panggil `enableCsrfProtection()` tepat setelah `NestFactory.create()`.
- `app.useSecurityHeaders()` (lihat [Header keamanan](/security/helmet)) berbagi request hook yang sama. Anda dapat memanggil kedua method dalam urutan apa pun: header selalu ditulis sebelum pemeriksaan CSRF berjalan, sehingga request yang ditolak juga membawanya.
- `setGlobalPrefix()` dan `enableVersioning()` dapat dipanggil sebelum atau sesudah `enableCsrfProtection()`, karena pengecualian diselesaikan saat aplikasi diinisialisasi.

#### Request yang ditolak

Request yang ditolak berubah menjadi `ForbiddenException`, yang melewati [exception filter](/exception-filters) global Anda seperti exception lainnya. Tanpa filter kustom, client menerima response `403` seperti berikut:

```json
{
  "message": "Cross-origin request detected from Sec-Fetch-Site header",
  "error": "Forbidden",
  "statusCode": 403
}
```

Ketika request tidak memiliki header `Sec-Fetch-Site` dan nilai `Origin`-nya tidak cocok dengan `Host`, pesannya adalah `Cross-origin request detected, and/or browser is out of date: Sec-Fetch-Site is missing, and Origin does not match Host`.

Karena pemeriksaan berjalan sebelum routing, filter, guard, dan interceptor dengan cakupan controller tidak berjalan untuk request yang ditolak.

#### Opsi

Method `enableCsrfProtection()` menerima objek opsi opsional:

```typescript
app.enableCsrfProtection({
  trustedOrigins: ['https://admin.example.com'],
  exclude: [{ path: 'webhooks/stripe', method: RequestMethod.POST }],
});
```

| Opsi             | Tipe                                                      | Deskripsi                                                                                        |
| ---------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `trustedOrigins` | `string[]`                                                | Origin yang boleh mengirim request cross-origin pengubah state. Default-nya tidak ada.           |
| `exclude`        | array berisi path dan objek `RouteInfo`, atau fungsi      | Request yang melewati pemeriksaan. Hanya diperiksa untuk request yang seharusnya ditolak.        |

Opsi lain apa pun akan ditolak saat method dipanggil.

#### Origin tepercaya

Frontend yang disajikan dari origin lain, seperti panel admin pada subdomain sejajar, mengirimkan request cross-origin. Browser melaporkannya sebagai `same-site` atau `cross-site`, sehingga request tersebut ditolak kecuali Anda mencantumkan origin frontend di `trustedOrigins`:

```typescript
app.enableCsrfProtection({
  trustedOrigins: ['https://admin.example.com', 'http://localhost:4200'],
});
```

Setiap entri harus berupa origin terserialisasi dalam bentuk `scheme://host[:port]`:

- Path (bahkan `/` di akhir), query string, fragment, kredensial, dan wildcard tidak diperbolehkan. Cantumkan setiap origin secara terpisah.
- Entri dinormalisasi dengan cara browser menserialisasi header `Origin`: huruf kecil, tanpa port default. `https://Example.com:443` menjadi `https://example.com`.
- Request dikecualikan apabila header `Origin`-nya sama persis dengan salah satu entri.

Entri yang tidak valid akan melempar error saat startup, misalnya `Invalid trusted origin "https://example.com/": expected "scheme://host[:port]", without a path, query string or fragment.`

> warning **Peringatan** Origin yang diizinkan oleh [CORS](/security/cors) tidak dipercaya secara otomatis. Jika frontend cross-origin mengirim request pengubah state dengan kredensial, cantumkan origin-nya di `trustedOrigins` juga.

#### Mengecualikan route

Request server-to-server biasanya tidak membawa `Sec-Fetch-Site` maupun `Origin`, sehingga lolos pemeriksaan tanpa konfigurasi apa pun. Kecualikan sebuah route ketika harus menerima request dari origin asing, misalnya dari pengirim webhook yang menetapkan header `Origin`, atau dari identity provider yang mengembalikan pengguna ke aplikasi Anda melalui form `POST` cross-site (SAML, atau mode response `form_post` pada OAuth).

Pengecualian dideklarasikan seperti pada `MiddlewareConsumer.exclude()` (lihat [Middleware](/middleware)): sebagai path, yang cocok dengan setiap request method, atau sebagai objek `RouteInfo` dengan `path`, `method`, dan `version` opsional. Path dideklarasikan tanpa global prefix:

```typescript
// main.ts
import { RequestMethod } from '@nestjs/common';

app.setGlobalPrefix('api');
app.enableCsrfProtection({
  exclude: [
    // POST /api/webhooks/stripe
    { path: 'webhooks/stripe', method: RequestMethod.POST },
    // POST /api/auth/saml/callback
    { path: 'auth/saml/callback', method: RequestMethod.POST },
  ],
});
```

Pengecualian diselesaikan saat aplikasi diinisialisasi:

- [Global prefix](/faq/global-prefix) ditambahkan, kecuali route dikecualikan darinya. Jika pengecualian cocok dengan path yang dikecualikan dari prefix dan tidak memiliki parameter atau wildcard, pengecualian tersebut juga berlaku untuk path itu, yang disajikan tanpa prefix. Pencocokan ini selalu peka huruf besar/kecil (case-sensitive). Misalnya, dengan `webhooks/stripe` dikecualikan dari prefix, `webhooks/*path` mengecualikan baik `/api/webhooks/github` maupun `/webhooks/stripe`.
- Dengan [URI versioning](/http/versioning), segmen versi dari property `version` ditambahkan. Versi default tidak diterapkan, jadi tetapkan `version` pada pengecualian untuk route yang diberi versi.
- Parameter route dan wildcard bekerja seperti pada path route, misalnya `webhooks/:provider` atau `webhooks/*path`.

Berbeda dengan `MiddlewareConsumer.exclude()`, pencocokannya bersifat tepat (exact), karena pencocokan yang longgar dapat membiarkan request mencapai route yang tidak dikecualikan:

- Pencocokan peka huruf besar/kecil (case-sensitive), dan garis miring di akhir (trailing slash) tidak cocok. Query string diabaikan.
- Path request non-kanonis tidak pernah cocok: path yang mengandung segmen `//`, `.`, atau `..`, `;`, `#`, `\`, atau `.`, `/`, atau `\` yang di-encode persen. Request semacam itu melewati pemeriksaan seperti biasa, sehingga perlindungan gagal secara tertutup (fails closed).
- Pada Fastify, pengecualian dicocokkan terhadap URL sebelum `rewriteUrl` berjalan, seperti halnya `MiddlewareConsumer.exclude()`.

Jika aplikasi Fastify Anda mengaktifkan opsi router `ignoreTrailingSlash` atau `caseSensitive: false`, varian dari path yang dikecualikan tetap mencapai route tetapi tidak dikecualikan, sehingga akan ditolak. Jika client memerlukan varian tersebut, cantumkan secara eksplisit. Karena garis miring di akhir dihapus dari path pengecualian, gunakan grup opsional untuk mencocokkannya:

```typescript
app.enableCsrfProtection({
  exclude: [
    // matches /webhooks/stripe and /webhooks/stripe/
    { path: 'webhooks/stripe{/}', method: RequestMethod.POST },
    // a variant accepted with caseSensitive: false
    { path: 'webhooks/Stripe', method: RequestMethod.POST },
  ],
});
```

Selain daftar, `exclude` juga menerima predikat yang menerima objek request platform (Express `Request`, `FastifyRequest`, atau `NodeRequest`) dan mengembalikan `true` untuk melewati pemeriksaan. Predikat hanya dipanggil untuk request yang seharusnya ditolak.

> warning **Peringatan** Predikat menerima request mentah, sehingga tidak ada satu pun aturan pencocokan di atas yang berlaku padanya. Misalnya, predikat yang menguji apakah `request.url` dimulai dengan `/public/` juga melewati pemeriksaan untuk `/public/../account`, yang dapat diselesaikan oleh router atau proxy menjadi `/account`. Utamakan menggunakan daftar route sebisa mungkin.

#### Keterbatasan

- Proteksi ini bukan skema token. Proteksi ini mengandalkan header `Sec-Fetch-Site` browser, yang hanya dikirim oleh browser ke origin yang aman (HTTPS atau `localhost`), atau pada header `Origin`.
- Request `GET`, `HEAD`, dan `OPTIONS` tidak pernah diperiksa, jadi handler untuk method-method ini tidak boleh mengubah state.
- Fallback `Origin`/`Host` tidak mengetahui skema. Untuk browser yang tidak mengirim `Sec-Fetch-Site`, request dari `http://example.com` ke `https://example.com` diizinkan (fails open), seperti di Go. [HSTS](/security/helmet#header-default), yang dikirim oleh `app.useSecurityHeaders()` secara default, memitigasi hal ini.
- `X-Forwarded-Host` diabaikan. Di balik proxy yang menulis ulang header `Host`, browser yang tidak mengirim `Sec-Fetch-Site` akan menggunakan fallback dan menerima `403`. Konfigurasikan proxy untuk mempertahankan `Host`, atau tambahkan origin publik Anda ke `trustedOrigins`.
- Response `403` tidak membawa header CORS saat CORS didaftarkan setelah proteksi, seperti yang terjadi pada opsi `cors` dari `NestFactory.create()`.
- Middleware yang didaftarkan dengan `app.use()` sebelum `enableCsrfProtection()` berjalan sebelum pemeriksaan, dan request yang dijawab oleh middleware tersebut tidak diperiksa.
- Request upgrade WebSocket tidak diperiksa. Jika [gateway](/websockets/gateways) Anda mengautentikasi koneksi dengan cookie, validasi header `Origin` dari handshake secara mandiri.

#### Kapan Anda memerlukan pendekatan berbasis token

CSRF menyalahgunakan kredensial yang dilampirkan browser ke request secara otomatis, sehingga klien non-browser, seperti aplikasi seluler, alat CLI, dan server lain, tidak memerlukan proteksi CSRF. Request mereka tidak membawa `Sec-Fetch-Site` maupun `Origin`, dan diizinkan.

Setiap browser evergreen telah mengirim `Sec-Fetch-Site` sejak 2023. Browser yang sangat lama yang tidak mengirim kedua header tersebut terlihat seperti klien non-browser, sehingga request mereka juga diizinkan. Jika Anda harus melindungi pengguna browser semacam itu, tambahkan skema berbasis token, seperti yang dijelaskan di bawah ini.

#### Proteksi berbasis token

Skema berbasis token menyimpan secret dalam cookie atau session, dan mengharuskan klien mengirim token yang cocok pada setiap request yang mengubah state. Skema ini memerlukan perubahan pada kode klien Anda dan package yang bergantung pada platform yang digunakan.

##### Express

Instal package [csrf-csrf](https://github.com/Psifi-Solutions/csrf-csrf):

```bash
$ npm i csrf-csrf
```

Kemudian daftarkan middleware-nya sebagai middleware global. Fungsi `doubleCsrf()` memerlukan opsi `getSecret` dan `getSessionIdentifier`; opsi lainnya memiliki nilai default:

```typescript
// main.ts
import { doubleCsrf } from 'csrf-csrf';

const { doubleCsrfProtection } = doubleCsrf(doubleCsrfOptions);
app.use(doubleCsrfProtection);
```

> warning **Peringatan** Sebagaimana dicatat dalam [dokumentasi csrf-csrf](https://github.com/Psifi-Solutions/csrf-csrf?tab=readme-ov-file#getting-started), middleware ini memerlukan middleware session atau `cookie-parser` yang diinisialisasi terlebih dahulu. `doubleCsrf()` juga mengembalikan fungsi yang menghasilkan token yang diberikan route Anda kepada klien. Silakan merujuk ke dokumentasi untuk detail lebih lanjut.

##### Fastify

Instal package [@fastify/csrf-protection](https://github.com/fastify/csrf-protection):

```bash
$ npm i @fastify/csrf-protection
```

Kemudian daftarkan sebagai plugin Fastify:

```typescript
// main.ts
import fastifyCsrf from '@fastify/csrf-protection';

// after registering a storage plugin
await app.register(fastifyCsrf);
```

> warning **Peringatan** Sebagaimana dijelaskan dalam [dokumentasi @fastify/csrf-protection](https://github.com/fastify/csrf-protection#usage), plugin ini memerlukan plugin penyimpanan (`@fastify/cookie`, `@fastify/session`, atau `@fastify/secure-session`) yang didaftarkan terlebih dahulu.
