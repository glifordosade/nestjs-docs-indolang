### Koneksi keep-alive

Saat aplikasi dimatikan, Nest menutup server HTTP setelah hook `onModuleDestroy()` dan `beforeApplicationShutdown()` selesai dijalankan: server berhenti menerima koneksi baru, menutup koneksi keep-alive yang menganggur, dan menunggu request yang sedang berjalan hingga selesai. Begitu shutdown dimulai, response membawa header `Connection: close`, sehingga koneksi yang dipertahankan tetap hidup akan ditutup bersama response-nya.

Response yang tidak berakhir dengan sendirinya, seperti stream [Server-Sent Events](/http/server-sent-events), membuat `app.close()` terus menunggu hingga klien terputus. Jika Anda ingin aplikasi selalu keluar tanpa menunggu koneksi tersebut berakhir, aktifkan opsi `forceCloseConnections` saat membuat aplikasi NestJS Anda. Opsi ini menutup setiap koneksi yang terbuka saat server ditutup, sehingga request yang masih berjalan akan gagal.

> info **Petunjuk** Sebagian besar pengguna tidak memerlukan opsi ini. Gejala umum bahwa Anda membutuhkannya adalah aplikasi yang tidak keluar saat diharapkan, biasanya dengan `app.enableShutdownHooks()` aktif, dan paling sering selama pengembangan saat dijalankan dengan `--watch`.

#### Penggunaan

Pada berkas `main.ts` Anda, aktifkan opsi tersebut saat membuat aplikasi NestJS Anda:

```typescript
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    forceCloseConnections: true,
  });
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
```

> info **Catatan** Adapter Express, Fastify, dan Node semuanya mengimplementasikan opsi aplikasi `forceCloseConnections`. Dengan Fastify, ini memerlukan NestJS v12.1 atau yang lebih baru. Pada versi sebelumnya, teruskan opsi server `forceCloseConnections` milik Fastify sendiri ke constructor `FastifyAdapter` sebagai gantinya.

#### Menolak request selama shutdown

Untuk mengembalikan `503 Service Unavailable` bagi request yang mencapai aplikasi saat sedang dimatikan, aktifkan opsi `return503OnClosing`. Sejak saat shutdown dimulai, sebelum hook `onModuleDestroy()` dipanggil, request ini akan mendapatkan 503 dengan header `Connection: close`, sehingga klien mengirim request berikutnya pada koneksi lain, misalnya ke instance lain di belakang load balancer Anda. Request yang sedang berjalan tetap akan diselesaikan.

```typescript
const app = await NestFactory.create(AppModule, {
  return503OnClosing: true,
});
```

Dengan opsi ini, koneksi yang memiliki request yang sedang berjalan tetap terbuka setelah response-nya dikirim, dan `app.close()` dapat menunggunya hingga mencapai `keepAliveTimeout` milik server.
