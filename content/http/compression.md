### Kompresi

Kompresi dapat mengurangi ukuran body response secara signifikan, sehingga aplikasi web dimuat lebih cepat.

Untuk situs web dengan **lalu lintas tinggi** di produksi, kami sangat menyarankan untuk memindahkan proses kompresi dari server aplikasi, biasanya ke reverse proxy (misalnya, Nginx). Dalam kasus tersebut, jangan gunakan middleware kompresi.

#### Penggunaan dengan Express (default)

Gunakan package middleware [compression](https://github.com/expressjs/compression) untuk mengaktifkan kompresi response. Package ini mendukung encoding gzip, deflate, dan Brotli, serta memilih salah satunya berdasarkan header `Accept-Encoding` dari request.

Pertama, instal package yang diperlukan:

```bash
$ npm i --save compression
$ npm i --save-dev @types/compression
```

Setelah instalasi selesai, terapkan middleware kompresi secara global:

```typescript
import compression from 'compression';
// somewhere in your initialization file
app.use(compression());
```

#### Penggunaan dengan Fastify

Jika Anda menggunakan `FastifyAdapter`, gunakan plugin [@fastify/compress](https://github.com/fastify/fastify-compress) sebagai gantinya:

```bash
$ npm i --save @fastify/compress
```

Setelah instalasi selesai, daftarkan plugin `@fastify/compress`. Plugin ini mengompresi semua response yang memenuhi syarat secara default.

> warning **Peringatan** Pastikan Anda meneruskan tipe `NestFastifyApplication` saat membuat aplikasi. Jika tidak, method `register()` tidak tersedia untuk menerapkan plugin.

```typescript
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';

import compression from '@fastify/compress';

// inside bootstrap()
const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
await app.register(compression);
```

Secara default, `@fastify/compress` menggunakan encoding pertama yang diterima klien, dalam urutan preferensi berikut: `zstd` (pada versi Node.js yang mendukungnya), `br` (Brotli), `gzip`, dan `deflate`. Brotli mencapai rasio kompresi yang tinggi, tetapi tingkat kualitas yang lebih tinggi berjalan lambat. Plugin ini mengatur kualitas Brotli (`BROTLI_PARAM_QUALITY`) ke 4 secara default, alih-alih default zlib yaitu 11. Anda dapat mengaturnya antara 0 (tercepat) hingga 11 (output terkecil), dengan menukar waktu kompresi terhadap ukuran response. Sesuaikan nilai ini untuk beban kerja Anda. Contoh berikut mengatur kualitas secara eksplisit:

```typescript
import { constants } from 'node:zlib';
// somewhere in your initialization file
await app.register(compression, { brotliOptions: { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } } });
```

Sebagai alternatif, Anda dapat membatasi `@fastify/compress` hanya pada gzip dan deflate. Response mungkin lebih besar, tetapi dikompresi lebih cepat.

Untuk menentukan encoding, teruskan opsi `encodings` pada argumen kedua ke `app.register()`:

```typescript
await app.register(compression, { encodings: ['gzip', 'deflate'] });
```

Konfigurasi ini memberi tahu `@fastify/compress` untuk hanya menggunakan encoding gzip dan deflate, dengan memprioritaskan gzip ketika klien mendukung keduanya.
