### Body mentah

Salah satu alasan paling umum untuk mengakses raw request body adalah verifikasi tanda tangan webhook. Memverifikasi tanda tangan webhook biasanya memerlukan request body yang belum di-parse untuk menghitung hash HMAC.

> warning **Peringatan** Fitur ini hanya berfungsi jika middleware body parser global bawaan diaktifkan, yaitu Anda tidak boleh meneruskan `bodyParser: false` saat membuat aplikasi.

#### Gunakan dengan Express

Pertama, aktifkan opsi tersebut saat membuat aplikasi Nest Express Anda:

```typescript
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

// in the "bootstrap" function
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  rawBody: true,
});
await app.listen(process.env.PORT ?? 3000);
```

Untuk mengakses raw request body di dalam controller, beri tipe request dengan interface praktis `RawBodyRequest`, yang mengekspos field `rawBody`:

```typescript
import { Controller, Post, type RawBodyRequest, Req } from '@nestjs/common';
import type { Request } from 'express';

@Controller('cats')
class CatsController {
  @Post()
  create(@Req() req: RawBodyRequest<Request>) {
    const raw = req.rawBody; // returns a `Buffer`.
  }
}
```

#### Mendaftarkan parser lain

Secara default, hanya parser `json` dan `urlencoded` yang didaftarkan. Untuk menggunakan parser lain, daftarkan secara eksplisit.

Sebagai contoh, untuk mendaftarkan parser `text`:

```typescript
app.useBodyParser('text');
```

> warning **Peringatan** Pastikan Anda meneruskan tipe aplikasi yang benar ke pemanggilan `NestFactory.create()`. Untuk aplikasi Express, tipe yang benar adalah `NestExpressApplication`; jika tidak, method `useBodyParser()` tidak akan ditemukan.

#### Batas ukuran body parser

Jika aplikasi Anda perlu mem-parse body yang lebih besar dari nilai default Express sebesar `100kb`, naikkan batasnya:

```typescript
app.useBodyParser('json', { limit: '10mb' });
```

Method `useBodyParser()` menghormati opsi `rawBody` yang diteruskan dalam opsi aplikasi.

#### Gunakan dengan Fastify

Pertama, aktifkan opsi tersebut saat membuat aplikasi Nest Fastify Anda:

```typescript
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';

// in the "bootstrap" function
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter(),
  {
    rawBody: true,
  },
);
await app.listen(process.env.PORT ?? 3000);
```

Untuk mengakses raw request body di dalam controller, beri tipe request dengan interface praktis `RawBodyRequest`, yang mengekspos field `rawBody`:

```typescript
import { Controller, Post, type RawBodyRequest, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

@Controller('cats')
class CatsController {
  @Post()
  create(@Req() req: RawBodyRequest<FastifyRequest>) {
    const raw = req.rawBody; // returns a `Buffer`.
  }
}
```

#### Mendaftarkan parser lain

Secara default, hanya parser `application/json` dan `application/x-www-form-urlencoded` yang didaftarkan. Untuk menggunakan parser lain, daftarkan secara eksplisit.

Sebagai contoh, untuk mendaftarkan parser `text/plain`:

```typescript
app.useBodyParser('text/plain');
```

> warning **Peringatan** Pastikan Anda meneruskan tipe aplikasi yang benar ke pemanggilan `NestFactory.create()`. Untuk aplikasi Fastify, tipe yang benar adalah `NestFastifyApplication`; jika tidak, method `useBodyParser()` tidak akan ditemukan.

#### Batas ukuran body parser

Jika aplikasi Anda perlu mem-parse body yang lebih besar dari nilai default Fastify sebesar 1 MiB, naikkan batasnya:

```typescript
const bodyLimit = 10_485_760; // 10MiB
app.useBodyParser('application/json', { bodyLimit });
```

Method `useBodyParser()` menghormati opsi `rawBody` yang diteruskan dalam opsi aplikasi.

#### Gunakan dengan adapter Node

`NodeAdapter` bekerja seperti yang dijelaskan untuk Express: teruskan `rawBody: true` dengan tipe `NestNodeApplication`, beri tipe request sebagai `RawBodyRequest<NodeRequest>` (`NodeRequest` diekspor dari `@nestjs/platform-node`), dan panggil `useBodyParser()` dengan argumen yang sama.
