### Session

**HTTP session** menyimpan informasi tentang pengguna di berbagai request, yang sangat berguna untuk aplikasi [MVC](/http/mvc).

#### Gunakan dengan Express (default)

Pertama, instal package [express-session](https://github.com/expressjs/session) (dan tipe-tipenya, untuk pengguna TypeScript):

```shell
$ npm i express-session
$ npm i -D @types/express-session
```

Setelah instalasi selesai, terapkan middleware `express-session` sebagai middleware global (misalnya, di file `main.ts` Anda):

```typescript
import session from 'express-session';
// somewhere in your initialization file
app.use(
  session({
    secret: 'my-secret',
    resave: false,
    saveUninitialized: false,
  }),
);
```

> warning **Perhatian** Penyimpanan session sisi server default sengaja tidak dirancang untuk lingkungan produksi. Penyimpanan ini mengalami kebocoran memori di sebagian besar kondisi, tidak dapat diskalakan melampaui satu proses, dan dimaksudkan untuk debugging serta pengembangan. Baca lebih lanjut di [repositori express-session](https://github.com/expressjs/session).

`secret` digunakan untuk menandatangani cookie ID session. Nilainya dapat berupa string (satu secret) atau array secret. Jika Anda menyediakan array, hanya elemen pertama yang digunakan untuk menandatangani cookie ID session, sementara semua elemen dipertimbangkan saat memverifikasi tanda tangan dalam request. Secret tidak boleh mudah ditebak; kumpulan karakter acak adalah pilihan terbaik.

Mengaktifkan opsi `resave` memaksa session untuk disimpan kembali ke session store, meskipun session tersebut tidak pernah dimodifikasi selama request. Nilai default-nya adalah `true`, tetapi mengandalkan nilai default sudah deprecated karena nilai default-nya akan berubah di masa mendatang.

Demikian pula, mengaktifkan opsi `saveUninitialized` memaksa session yang "belum diinisialisasi" untuk disimpan ke store. Sebuah session dianggap belum diinisialisasi ketika masih baru tetapi belum dimodifikasi. Memilih `false` berguna untuk mengimplementasikan session login, mengurangi penggunaan penyimpanan server, atau mematuhi hukum yang mewajibkan izin sebelum mengatur cookie. Memilih `false` juga membantu mengatasi race condition saat klien melakukan beberapa request paralel tanpa session (lihat [dokumentasi `saveUninitialized`](https://github.com/expressjs/session#saveuninitialized)).

Middleware `session` menerima beberapa opsi lainnya. Baca lebih lanjut tentang opsi-opsi tersebut di [dokumentasi API express-session](https://github.com/expressjs/session#options).

> info **Petunjuk** Opsi `cookie.secure: true` sangat disarankan. Namun, opsi ini memerlukan situs web yang mengaktifkan HTTPS, karena cookie aman hanya dikirim melalui HTTPS. Jika `secure` diatur dan Anda mengakses situs Anda melalui HTTP, cookie tidak akan diatur. Jika server Node.js Anda berjalan di balik proxy dan Anda menggunakan `secure: true`, Anda perlu memercayai proxy tersebut: atur `"trust proxy"` di Express, atau teruskan opsi `trustProxy` ke `NodeAdapter` (lihat [Rate limiting](/security/rate-limiting#proxy)).

Dengan konfigurasi ini, Anda dapat mengatur dan membaca nilai session dari dalam route handler, seperti berikut:

```typescript
@Get()
findAll(@Req() request: Request) {
  request.session.visits = request.session.visits ? request.session.visits + 1 : 1;
}
```

> info **Petunjuk** Decorator `@Req()` diimpor dari package `@nestjs/common`, sedangkan `Request` diimpor dari package `express`.

Sebagai alternatif, Anda dapat menggunakan decorator `@Session()` untuk mengekstrak objek session dari request, seperti berikut:

```typescript
@Get()
findAll(@Session() session: Record<string, any>) {
  session.visits = session.visits ? session.visits + 1 : 1;
}
```

> info **Petunjuk** Decorator `@Session()` diimpor dari package `@nestjs/common`.

#### Gunakan dengan Fastify

Pertama, instal package yang diperlukan:

```shell
$ npm i @fastify/secure-session
```

Setelah instalasi selesai, daftarkan plugin `@fastify/secure-session`:

```typescript
import secureSession from '@fastify/secure-session';

// somewhere in your initialization file
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter(),
);
await app.register(secureSession, {
  secret: 'averylogphrasebiggerthanthirtytwochars',
  salt: 'mq9hDxBVDbspDR6n',
});
```

> info **Petunjuk** Anda juga dapat [membuat kunci terlebih dahulu](https://github.com/fastify/fastify-secure-session) atau menggunakan [rotasi kunci](https://github.com/fastify/fastify-secure-session#using-keys-with-key-rotation).

Baca lebih lanjut tentang opsi yang tersedia di [repositori @fastify/secure-session](https://github.com/fastify/fastify-secure-session).

Dengan konfigurasi ini, Anda dapat mengatur dan membaca nilai session dari dalam route handler, seperti berikut:

```typescript
@Get()
findAll(@Req() request: FastifyRequest) {
  const visits = request.session.get('visits');
  request.session.set('visits', visits ? visits + 1 : 1);
}
```

Sebagai alternatif, Anda dapat menggunakan decorator `@Session()` untuk mengekstrak objek session dari request, seperti berikut:

```typescript
@Get()
findAll(@Session() session: secureSession.Session) {
  const visits = session.get('visits');
  session.set('visits', visits ? visits + 1 : 1);
}
```

> info **Petunjuk** Decorator `@Session()` diimpor dari package `@nestjs/common`, sedangkan `secureSession.Session` berasal dari package `@fastify/secure-session` (pernyataan import: `import * as secureSession from '@fastify/secure-session'`).
