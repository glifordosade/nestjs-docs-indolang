### Header keamanan

Header keamanan, seperti yang diatur oleh [Helmet](https://github.com/helmetjs/helmet), memberi tahu browser untuk mengaktifkan proteksi terhadap serangan web terkenal seperti cross-site scripting dan clickjacking. Contohnya adalah `Content-Security-Policy`, `Strict-Transport-Security`, dan `X-Frame-Options`.

Mulai dari NestJS v12.1, Nest dapat mengatur header ini untuk Anda dengan `app.useSecurityHeaders()`. Method ini menggunakan nilai default yang sama dengan Helmet 8, bekerja dengan cara yang sama pada Express, Fastify, dan [Node adapter](/http/performance#node-adapter), serta tidak memerlukan package tambahan.

#### Memulai

Untuk mengaktifkan header tersebut, panggil method `useSecurityHeaders()` pada objek aplikasi Nest:

```typescript
// main.ts
const app = await NestFactory.create(AppModule);
app.useSecurityHeaders();
await app.listen(process.env.PORT ?? 3000);
```

Header ini diatur pada setiap response: response route, response `404`, response error, response yang ditolak oleh [proteksi CSRF](/security/csrf), dan stream Server-Sent Events. Header `X-Powered-By` dihapus. Aturan berikut berlaku:

- Panggil `useSecurityHeaders()` sebelum `app.init()` atau `app.listen()`. Memanggilnya setelah itu, atau memanggilnya dua kali, akan melempar error.
- Opsi divalidasi saat Anda memanggil method tersebut, sehingga konfigurasi yang salah akan gagal saat startup (lihat [Mengonfigurasi header](/security/helmet#mengonfigurasi-header)).
- Header ditulis oleh middleware tingkat framework (Express dan Node adapter) atau hook `onRequest` (Fastify), yang didaftarkan pada titik saat Anda memanggil method tersebut. Middleware yang didaftarkan dengan `app.use()` sebelum pemanggilan tersebut berjalan terlebih dahulu, dan response yang dikirim sendiri oleh middleware tersebut tidak membawa header tersebut, jadi panggil `useSecurityHeaders()` tepat setelah `NestFactory.create()`.
- `app.enableCsrfProtection()` berbagi hook request yang sama. Anda dapat memanggil kedua method dalam urutan apa pun: header selalu ditulis sebelum pemeriksaan CSRF berjalan.

#### Header default

Tanpa opsi, `useSecurityHeaders()` mengirim header berikut, dengan nilai yang sama seperti Helmet 8:

| Header                              | Nilai default                                                             | Opsi                            |
| ----------------------------------- | ------------------------------------------------------------------------- | ------------------------------- |
| `Content-Security-Policy`           | Lihat [Content Security Policy](/security/helmet#content-security-policy) | `contentSecurityPolicy`         |
| `Cross-Origin-Embedder-Policy`      | Tidak dikirim                                                             | `crossOriginEmbedderPolicy`     |
| `Cross-Origin-Opener-Policy`        | `same-origin`                                                             | `crossOriginOpenerPolicy`       |
| `Cross-Origin-Resource-Policy`      | `same-origin`                                                             | `crossOriginResourcePolicy`     |
| `Origin-Agent-Cluster`              | `?1`                                                                      | `originAgentCluster`            |
| `Referrer-Policy`                   | `no-referrer`                                                             | `referrerPolicy`                |
| `Strict-Transport-Security`         | `max-age=31536000; includeSubDomains`                                     | `strictTransportSecurity`       |
| `X-Content-Type-Options`            | `nosniff`                                                                 | `xContentTypeOptions`           |
| `X-DNS-Prefetch-Control`            | `off`                                                                     | `xDnsPrefetchControl`           |
| `X-Download-Options`                | `noopen`                                                                  | `xDownloadOptions`              |
| `X-Frame-Options`                   | `SAMEORIGIN`                                                              | `xFrameOptions`                 |
| `X-Permitted-Cross-Domain-Policies` | `none`                                                                    | `xPermittedCrossDomainPolicies` |
| `X-XSS-Protection`                  | `0`                                                                       | `xXssProtection`                |
| `X-Powered-By`                      | Dihapus                                                                   | `xPoweredBy`                    |

> info **Petunjuk** Browser mengabaikan `Strict-Transport-Security` melalui HTTP biasa, dan `X-XSS-Protection: 0` menonaktifkan auditor XSS pada browser lama, yang sebelumnya justru menjadi sumber kerentanan.

#### Mengonfigurasi header

Setiap opsi mengontrol satu header. Berikan `false` untuk mengecualikan header tersebut, `true` untuk mengirim nilai default-nya, atau sebuah objek untuk mengonfigurasinya:

```typescript
app.useSecurityHeaders({
  xFrameOptions: false,
  strictTransportSecurity: { maxAge: 63072000, preload: true },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
});
```

Opsi yang menerima sebuah objek menggunakan property berikut:

| Opsi                            | Property                                                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contentSecurityPolicy`         | `directives`, `useDefaults` (default `true`), dan `reportOnly` (default `false`). Lihat [Content Security Policy](/security/helmet#content-security-policy). |
| `crossOriginEmbedderPolicy`     | `policy`: `'require-corp'` (dikirim untuk `true`), `'credentialless'`, atau `'unsafe-none'`.                                                          |
| `crossOriginOpenerPolicy`       | `policy`: `'same-origin'` (default), `'same-origin-allow-popups'`, `'noopener-allow-popups'`, atau `'unsafe-none'`.                                   |
| `crossOriginResourcePolicy`     | `policy`: `'same-origin'` (default), `'same-site'`, atau `'cross-origin'`.                                                                            |
| `referrerPolicy`                | `policy`: kebijakan referrer seperti `'strict-origin-when-cross-origin'` (default `'no-referrer'`), atau daftar kebijakan yang dibaca browser sebagai rantai fallback. |
| `strictTransportSecurity`       | `maxAge` dalam detik (default `31536000`, yaitu 365 hari), `includeSubDomains` (default `true`), dan `preload` (default `false`).                     |
| `xDnsPrefetchControl`           | `allow` (default `false`). `true` mengirim `on`.                                                                                                      |
| `xFrameOptions`                 | `action`: `'sameorigin'` (default) atau `'deny'`.                                                                                                     |
| `xPermittedCrossDomainPolicies` | `permittedPolicies`: `'none'` (default), `'master-only'`, `'by-content-type'`, atau `'all'`.                                                          |

Opsi lainnya, yaitu `originAgentCluster`, `xContentTypeOptions`, `xDownloadOptions`, `xPoweredBy`, dan `xXssProtection`, hanya menerima nilai boolean. Misalnya, `xPoweredBy: false` tetap mempertahankan header `X-Powered-By`.

Opsi yang tidak dikenal, property yang tidak dikenal, dan nilai yang tidak valid akan melempar error saat `useSecurityHeaders()` dipanggil. Nama opsi lama Helmet ditolak dengan petunjuk ke nama yang berlaku saat ini, misalnya `Invalid security headers configuration: unknown option "hsts" (helmet's legacy name, use "strictTransportSecurity").`

Sebuah route tetap dapat menimpa header dengan decorator [`@Header()`](/controllers#header-response), misalnya untuk mengizinkan situs lain memuat sebuah gambar:

```typescript
@Get('avatars/:id')
@Header('Cross-Origin-Resource-Policy', 'cross-origin')
findAvatar(@Param('id') id: string) {}
```

> info **Petunjuk** Pada Fastify, `reply.header()` juga menimpa header, tetapi `reply.removeHeader()` tidak dapat menghapus header yang diatur oleh `useSecurityHeaders()`.

#### Content Security Policy

`Content-Security-Policy` default sama dengan milik Helmet 8. Header ini dikirim dalam satu baris, tanpa spasi setelah titik koma:

```text
default-src 'self';
base-uri 'self';
font-src 'self' https: data:;
form-action 'self';
frame-ancestors 'self';
img-src 'self' data:;
object-src 'none';
script-src 'self';
script-src-attr 'none';
style-src 'self' https: 'unsafe-inline';
upgrade-insecure-requests
```

Gunakan property `directives` untuk mengubahnya:

```typescript
app.useSecurityHeaders({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'wss://realtime.example.com'],
      upgradeInsecureRequests: null,
    },
  },
});
```

Directive bekerja sebagai berikut:

- Nama ditulis dalam camelCase (`scriptSrc`) atau dalam kebab-case (`'script-src'`).
- Directive yang Anda atur **menggantikan** directive default dengan nama yang sama, jadi sertakan `'self'` apabila Anda ingin mempertahankannya. Directive lainnya ditambahkan ke kebijakan.
- Nilainya berupa string atau daftar string. `true` atau daftar kosong mengirim directive tanpa nilai, dan `null` atau `false` menghapus sebuah directive, termasuk yang default.
- Kata kunci, nonce, dan hash harus diapit tanda kutip tunggal, seperti pada `"'self'"`. `self` tanpa tanda kutip akan ditolak karena browser akan membacanya sebagai nama host.
- Nilai hanya boleh berisi karakter ASCII yang dapat dicetak, serta tidak boleh mengandung `;` maupun `,`, sehingga suatu nilai tidak dapat menambahkan directive atau kebijakan baru.

Untuk hanya mengirim directive milik Anda sendiri, atur `useDefaults` ke `false`. Kebijakan tersebut kemudian memerlukan directive `defaultSrc`, kecuali Anda mengatur `defaultSrc: null` untuk sengaja mengecualikannya.

Untuk mencoba sebuah kebijakan tanpa merusak halaman, atur `reportOnly` ke `true`. Nest kemudian mengirim `Content-Security-Policy-Report-Only`, dan browser akan melaporkan pelanggaran alih-alih memblokirnya. Tambahkan directive `report-to` atau `report-uri` untuk menerima laporan tersebut.

```typescript
app.useSecurityHeaders({
  contentSecurityPolicy: { reportOnly: true },
});
```

Untuk mengecualikan header ini sepenuhnya, atur `contentSecurityPolicy` ke `false`.

#### Swagger UI dan IDE GraphQL

Kebijakan ini berlaku untuk setiap response, termasuk halaman HTML dari perkakas API.

[Swagger UI](/openapi/introduction) yang disajikan oleh `@nestjs/swagger` memuat skrip dan stylesheet-nya dari aplikasi Anda, sehingga berfungsi dengan kebijakan default. Jika Anda menambahkan skrip menggunakan opsi `customJs`, tambahkan host-nya ke `scriptSrc`. Kode inline dari opsi `customJsStr` memerlukan `'unsafe-inline'`. Directive default `upgrade-insecure-requests` membuat browser memuat skrip dan stylesheet melalui HTTPS, sehingga jika Anda menyajikan Swagger UI melalui HTTP biasa di luar pengembangan lokal, misalnya pada server staging yang diakses melalui alamat IP, sumber daya tersebut gagal dimuat. Sajikan Swagger UI melalui HTTPS, atau hapus directive tersebut dengan `upgradeInsecureRequests: null`.

[GraphiQL](/graphql/quick-start#graphql-ide), sebagaimana disajikan oleh driver Apollo, memuat React dan GraphiQL dari `unpkg.com` dan dijalankan dengan skrip inline. Secara default, GraphiQL hanya diaktifkan ketika `NODE_ENV` bukan `production`, jadi longgarkan kebijakan hanya di lingkungan tersebut:

```typescript
const isProduction = process.env.NODE_ENV === 'production';

app.useSecurityHeaders({
  contentSecurityPolicy: isProduction
    ? true
    : {
        directives: {
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com'],
        },
      },
});
```

[Apollo Sandbox](/graphql/quick-start#apollo-sandbox), yang diaktifkan dengan `ApolloServerPluginLandingPageLocalDefault()`, memuat skrip, gambar, dan manifest-nya dari CDN Apollo, serta menyematkan Sandbox dalam sebuah frame:

```typescript
app.useSecurityHeaders({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        "'unsafe-inline'",
        'https://embeddable-sandbox.cdn.apollographql.com',
      ],
      imgSrc: [
        "'self'",
        'data:',
        'https://apollo-server-landing-page.cdn.apollographql.com',
      ],
      manifestSrc: [
        "'self'",
        'https://apollo-server-landing-page.cdn.apollographql.com',
      ],
      frameSrc: ["'self'", 'https://sandbox.embed.apollographql.com'],
    },
  },
});
```

> warning **Peringatan** `'unsafe-inline'` pada `script-src` menghilangkan sebagian besar perlindungan yang ditawarkan CSP terhadap cross-site scripting, untuk setiap halaman yang disajikan aplikasi Anda. Hindari penggunaannya di lingkungan production.

#### Menggunakan Helmet secara langsung

Aplikasi yang sudah menggunakan Helmet dapat tetap menggunakannya. Karena nama opsi pada `useSecurityHeaders()` sama dengan milik Helmet, konfigurasi Helmet biasanya dapat langsung dipindahkan saat Anda beralih, dengan dua pengecualian:

- Nilai directive CSP harus berupa string, daftar string, boolean, atau `null`. Fungsi, yang diterima Helmet untuk menghasilkan nonce per request, tidak didukung.
- Nama opsi lama Helmet ditolak:

| Nama lama Helmet               | Opsi                            |
| ------------------------------ | ------------------------------- |
| `dnsPrefetchControl`           | `xDnsPrefetchControl`           |
| `frameguard`                   | `xFrameOptions`                 |
| `hidePoweredBy`                | `xPoweredBy`                    |
| `hsts`                         | `strictTransportSecurity`       |
| `ieNoOpen`                     | `xDownloadOptions`              |
| `noSniff`                      | `xContentTypeOptions`           |
| `permittedCrossDomainPolicies` | `xPermittedCrossDomainPolicies` |
| `xssFilter`                    | `xXssProtection`                |

Untuk menggunakan Helmet secara langsung, instal package untuk platform Anda dan daftarkan sebelum pemanggilan `app.use()` lainnya atau fungsi setup yang mungkin memanggil `app.use()`. Platform yang mendasarinya menerapkan middleware sesuai urutan pendaftarannya, sehingga Helmet yang didaftarkan setelah sebuah route tidak berlaku untuk route tersebut. Directive CSP yang ditampilkan di atas juga berfungsi dengan opsi `contentSecurityPolicy` milik Helmet.

##### Express

```bash
$ npm i helmet
```

```typescript
// main.ts
import helmet from 'helmet';

app.use(helmet());
```

##### Fastify

Dengan `FastifyAdapter`, gunakan package [@fastify/helmet](https://github.com/fastify/fastify-helmet). Package ini adalah sebuah [plugin Fastify](https://fastify.dev/docs/latest/Reference/Plugins/), bukan middleware, jadi daftarkan dengan `app.register()`:

```bash
$ npm i @fastify/helmet
```

```typescript
// main.ts
import helmet from '@fastify/helmet';

await app.register(helmet);
```
