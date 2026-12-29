### Nest vs Fastify, Express, dan Hono

Fastify, Express, dan Hono merutekan request ke handler Anda, lalu Anda memilih atau menulis sendiri apa yang berjalan di sekitarnya. Nest mengorganisasi seluruh backend, dengan module, dependency injection, guard, pipe, dan package pihak pertama, serta berjalan di atas Express, Fastify, atau `node:http` bawaan Node. Jadi, Nest tidak menggantikan Fastify atau Express: keduanya bisa menjadi landasan tempat Nest berjalan. Halaman ini membantu Anda memilih.

#### Kapan menggunakan yang mana

| Apa yang Anda bangun | Pilihan yang lebih cocok | Mengapa |
| --- | --- | --- |
| Backend yang akan berkembang: lebih banyak module, lebih banyak pengembang, basis data, background job | Nest | Module, dependency injection, guard, dan pipe memberinya satu struktur yang seragam, dan layanan-layanannya mudah diuji |
| Sistem tingkat enterprise, dengan banyak tim dan basis kode berumur panjang | Nest | Setiap tim bekerja dalam struktur yang sama, dan tim inti menawarkan [dukungan enterprise](https://enterprise.nestjs.com) |
| API kecil dengan autentikasi, validasi, dan basis data | Nest atau Fastify | `nest new --minimal` dimulai dari [satu berkas](/cli/usages#proyek-satu-file), dan package pihak pertama menambahkan sisanya. Fastify melakukan hal yang sama dengan plugin dan lebih sedikit kode di sekitar setiap route |
| Microservice melalui Kafka, RabbitMQ, NATS, atau gRPC | Nest | [Transport](/microservices/basics) tersedia sebagai fitur pihak pertama dan berbagi satu model pemrograman |
| Layanan yang hanya akan memiliki beberapa route, seperti proxy atau penerima webhook | Fastify atau Hono | Tidak banyak yang perlu diorganisasi |
| API di Cloudflare Workers atau runtime edge lainnya | Hono | Dibangun di atas Web Standards dan berjalan secara natif di sana. Lihat [Cloudflare Workers](/faq/cloudflare-workers) |
| Frontend Next.js yang berbagi tipe route dengan API-nya, tanpa pembuatan kode otomatis | Hono | Klien RPC-nya menyimpulkan tipe dari route. Dengan Nest, [package bersama](/recipes/nextjs) menyimpan schema dan tipenya sebagai gantinya |
| Aplikasi Express yang sudah berjalan baik | Express, atau Nest satu route pada satu waktu | [Bermigrasi dari Express](/migrating/express) menjalankan keduanya secara berdampingan |
| Tingkat request tertinggi pada route yang melakukan sangat sedikit pekerjaan | Fastify | Unggul beberapa persen di depan Nest. Lihat [Performa](/faq/nest-vs-fastify-express-hono#performa) |

#### Apa yang tersedia pada masing-masing

| | Nest | Fastify | Express | Hono |
| --- | --- | --- | --- | --- |
| Module dan dependency injection | [Bawaan](/modules) | Plugin terenkapsulasi, tanpa container | Anda merancangnya sendiri | Anda merancangnya sendiri |
| Validasi request | [Pipe bawaan](/application/validation), dengan class atau library Standard Schema apa pun | JSON Schema pada setiap route, bawaan | Tambahkan library | `@hono/zod-validator` atau sejenisnya |
| Autentikasi | [`@nestjs/authentication`](/security/authentication) dan [guard](/guards) | `@fastify/jwt` dan plugin lainnya | Passport atau middleware Anda sendiri | `hono/jwt` dan middleware lainnya |
| OpenAPI | [`@nestjs/swagger`](/openapi/introduction) | `@fastify/swagger` | Tambahkan library | `@hono/zod-openapi` |
| WebSockets | [Gateway](/websockets/gateways), dengan Socket.IO atau `ws` | `@fastify/websocket` | Tambahkan library | Helper runtime seperti `@hono/node-ws` |
| Background job | [`@nestjs/bullmq`](/application/queues), dan [`@nestjs/workflows`](/reliability/workflows) untuk proses yang memakan waktu berhari-hari | Tambahkan library | Tambahkan library | Tambahkan library |
| Transport microservice | [`@nestjs/microservices`](/microservices/basics) | Tambahkan library | Tambahkan library | Tambahkan library |
| Streaming | [Mengembalikan `Response` atau stream](/http/streaming-responses) | Mengirim stream dari handler | Menulis ke response | `streamSSE` dan helper lainnya |
| Pengujian | [`@nestjs/testing`](/fundamentals/testing), yang dapat mengganti provider | `fastify.inject()` | Tambahkan Supertest | `app.request()` |
| Tipe yang dibagikan dengan frontend | [Package bersama](/recipes/nextjs) | Tambahkan library | Tambahkan library | Klien RPC bawaan |

Nest memiliki package pihak pertama yang lebih banyak daripada yang ditampilkan tabel ini, seperti surel, penyimpanan berkas, caching, lock, dan observabilitas. Lihat [Batteries included](/faq/batteries-included) untuk daftar lengkapnya.

#### Seberapa kecil sebuah aplikasi Nest dapat dibuat

`nest new my-api --minimal` menghasilkan sebuah aplikasi yang kodenya hanya terdiri dari satu berkas, `src/main.ts`:

```typescript
@@filename(src/main)
import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

@Injectable()
class AppService {
  getHello(): string {
    return 'Hello World!';
  }
}

@Controller()
class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}

@Module({
  controllers: [AppController],
  providers: [AppService],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Aplikasi tersebut tetap menjadi aplikasi yang sama seiring pertumbuhannya. `nest g resource users` menambahkan sebuah module, dan ketika `src/main.ts` mulai panjang, Anda memindahkan root module ke berkasnya sendiri. Lihat [Proyek satu berkas](/cli/usages#proyek-satu-file).

Class module juga bersifat opsional. Berikan metadatanya ke `NestFactory.create()` dan hapus deklarasi `AppModule`:

```typescript
@@filename(src/main)
const app = await NestFactory.create({
  controllers: [AppController],
  providers: [AppService],
});
await app.listen(process.env.PORT ?? 3000);
```

Lihat [Root module dari metadata](/modules#root-module-dari-metadata) untuk mengetahui kapan harus mengembalikan class tersebut.

Fastify, Express, dan Hono dimulai dengan lebih sedikit baris kode, yang tetap menjadi keunggulan selama aplikasi masih kecil. Seiring pertumbuhannya, tempat autentikasi berada, bagaimana setiap bagian berbagi layanan, dan bagaimana pengujian mengganti dependensi menjadi hal yang harus Anda rancang sendiri. Nest menentukan hal-hal tersebut sejak awal.

#### Performa

Jumlah request per detik pada `GET /`, dengan setiap server menjawab `Hello world!`, menggunakan `wrk -t4 -c100` selama 8 detik setelah pemanasan 3 detik, pada Node.js 24.20. Setiap angka adalah median dari 3 putaran:

| Server | `GET /` |
| --- | --- |
| Fastify | 57.1k |
| Nest on Node | 55.6k |
| Hono on Node | 53.1k |
| Nest on Fastify | 52.6k |
| Express | 37.0k |
| Nest on Express | 37.0k |

Jadi, dengan [`NodeAdapter`](/http/performance#node-adapter), Nest menangani sekitar 3% lebih sedikit request per detik dibandingkan Fastify murni, sekitar 5% lebih banyak dibandingkan Hono di Node, dan sekitar 50% lebih banyak dibandingkan Express murni.

Putaran terpisah pada M1 Pro, dengan parameter route dan body JSON:

| Server | `GET /users/:id` | `POST /echo` (JSON) |
| --- | --- | --- |
| Express | 35.6k | 30.1k |
| Fastify | 54.0k | 43.5k |
| Nest on Express | 34.5k | 28.2k |
| Nest on Fastify | 48.4k | 40.2k |
| Nest on Node | 51.0k | 42.4k |

Di sini Nest di Node berada dalam kisaran 3-6% dari Fastify murni dan tetap unggul 41-43% di depan Express murni.

Untuk menjalankannya sendiri, ikuti langkah-langkah di [nestjs/nest#18063](https://github.com/nestjs/nest/pull/18063#reproducing-the-benchmark), yang juga menyertakan server untuk Hono, Koa, Elysia, dan AdonisJS. Mesin lain memberikan selisih yang berbeda, dan angka Hono hanya mencakup Node, bukan runtime lain tempatnya berjalan.

Route-route ini hampir tidak melakukan pekerjaan apa pun. Route yang melakukan query ke basis data atau memanggil layanan lain menghabiskan sebagian besar waktunya untuk menunggu, sehingga bagi sebagian besar aplikasi, perbedaan ini tidak akan menjadi penentu pilihan.

#### Beralih ke Nest di kemudian hari

Pilihan tersebut tidak harus bersifat final:

- Dari Fastify, Nest berjalan pada server yang sama melalui `FastifyAdapter`, dan plugin Anda tetap berfungsi. Lihat [Bermigrasi dari Fastify](/migrating/fastify).
- Dari Express, route dipindahkan satu per satu sambil keduanya melayani request, atau semuanya sekaligus. Lihat [Bermigrasi dari Express](/migrating/express).
