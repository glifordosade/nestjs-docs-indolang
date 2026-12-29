### Serve Static

Untuk menyajikan konten statis, seperti single-page application (SPA), gunakan `ServeStaticModule` dari package [`@nestjs/serve-static`](https://www.npmjs.com/package/@nestjs/serve-static).

#### Instalasi

Pertama, instal package yang diperlukan:

```bash
$ npm install --save @nestjs/serve-static
```

#### Bootstrap

Setelah instalasi selesai, impor `ServeStaticModule` ke root `AppModule` dan konfigurasikan dengan meneruskan objek konfigurasi ke method `forRoot()`:

```typescript
import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'node:path';

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: join(import.meta.dirname, '..', 'client'),
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

Dengan ini, lakukan build situs web statis dan tempatkan kontennya di lokasi yang ditentukan oleh property `rootPath`.

#### Konfigurasi

[`ServeStaticModule`](https://github.com/nestjs/serve-static) menerima berbagai opsi untuk menyesuaikan perilakunya. Misalnya, Anda dapat mengatur path tempat aplikasi statis di-render, mengecualikan path tertentu, atau mengaktifkan maupun menonaktifkan response header `Cache-Control`. Lihat [interface `ServeStaticModuleOptions`](https://github.com/nestjs/serve-static/blob/master/lib/interfaces/serve-static-options.interface.ts) untuk daftar lengkap opsi.

> warning **Perhatian** Secara default, `renderPath` mencocokkan semua path, dan module merespons dengan berkas `index.html`. Ini mengaktifkan routing sisi klien untuk SPA Anda, sementara route yang dideklarasikan di controller Anda tetap ditangani oleh server. Anda dapat mengubah perilaku ini dengan menggabungkan opsi `serveRoot` dan `renderPath` bersama opsi lainnya. Dengan adapter Fastify, atur `serveStaticOptions.fallthrough` ke `true` untuk meniru perilaku fallthrough Express, yaitu mengirim `index.html` alih-alih error 404 untuk route yang tidak ada.

#### Contoh

Contoh yang dapat langsung dijalankan tersedia di [contoh serve-static](https://github.com/nestjs/nest/tree/master/sample/24-serve-static) di GitHub.
