### Model-View-Controller

Secara default, Nest menggunakan library [Express](https://github.com/expressjs/express) di balik layar. Akibatnya, setiap teknik penggunaan pola MVC (Model-View-Controller) di Express juga berlaku di Nest.

Pertama, buat kerangka aplikasi Nest baru menggunakan tool [CLI](https://github.com/nestjs/nest-cli):

```bash
$ npm i -g @nestjs/cli
$ nest new project
```

Untuk membuat aplikasi MVC, Anda juga memerlukan [template engine](https://expressjs.com/en/guide/using-template-engines.html) untuk merender view HTML:

```bash
$ npm install --save hbs
```

Contoh ini menggunakan engine `hbs` ([Handlebars](https://github.com/pillarjs/hbs#readme)), tetapi Anda dapat menggunakan engine apa pun yang sesuai dengan kebutuhan Anda. Setelah proses instalasi selesai, konfigurasikan instance Express menggunakan kode berikut:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
  );

  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  app.setBaseViewsDir(join(import.meta.dirname, '..', 'views'));
  app.setViewEngine('hbs');

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { join } from 'node:path';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(
    AppModule,
  );

  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  app.setBaseViewsDir(join(import.meta.dirname, '..', 'views'));
  app.setViewEngine('hbs');

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Kode ini memberi tahu Express bahwa direktori `public` menyimpan aset statis, direktori `views` berisi template, dan template engine `hbs` merender output HTML.

> info **Petunjuk** Pemanggilan yang sama bekerja dengan `NodeAdapter`: buat aplikasi menggunakan `new NodeAdapter()` dan tipe `NestNodeApplication` sebagai gantinya (lihat [Node adapter](/http/performance#node-adapter)). Adapter Node mendukung decorator `@Render()`, tetapi tidak mendukung method `res.render()` yang digunakan dalam [Rendering template dinamis](/http/mvc#rendering-template-dinamis) di bawah ini.

#### Rendering template

Sekarang, buat direktori `views` dengan template `index.hbs` di dalamnya. Template ini menampilkan `message` yang diteruskan dari controller:

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>App</title>
  </head>
  <body>
    {{ "{{ message }\}" }}
  </body>
</html>
```

Selanjutnya, buka file `app.controller` dan ganti isinya dengan kode berikut:

```typescript
@@filename(app.controller)
import { Get, Controller, Render } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  @Render('index')
  root() {
    return { message: 'Hello world!' };
  }
}
```

Kode ini menentukan template yang akan digunakan di decorator `@Render()`, dan nilai kembalian dari method route handler diteruskan ke template untuk dirender. Nilai kembaliannya adalah sebuah objek dengan property `message`, yang cocok dengan placeholder `message` di dalam template.

Saat aplikasi berjalan, buka browser Anda dan arahkan ke `http://localhost:3000`. Anda akan melihat pesan `Hello world!`.

#### Menambahkan layout

Engine `hbs` mendukung layout: template pembungkus bersama tempat view individual dirender. Untuk menggunakannya, atur variabel lokal `layout` dengan method `setLocal()` (pembungkus Nest untuk [app.locals](https://expressjs.com/en/5x/api.html#app.locals) di Express). Ubah kode sebelumnya menjadi sebagai berikut:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
  );

  app.setLocal('layout', 'layouts/app');
  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  app.setBaseViewsDir(join(import.meta.dirname, '..', 'views'));
  app.setViewEngine('hbs');

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { join } from 'node:path';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(
    AppModule,
  );

  app.setLocal('layout', 'layouts/app');
  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  app.setBaseViewsDir(join(import.meta.dirname, '..', 'views'));
  app.setViewEngine('hbs');

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Selanjutnya, buat folder `layouts` di dalam `views` dan tambahkan file `app.hbs` dengan konten berikut:

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>App</title>
  </head>
  <body>
    {{ '{' }}{{ '{' }}{{ '{' }}body{{ '}' }}{{ '}' }}{{ '}' }}
  </body>
</html>
```

Kemudian, perbarui file `index.hbs` menjadi:

```html
{{ "{{ message }\}" }}
```

Struktur file yang dihasilkan tampak sebagai berikut:

<div class="file-tree">
  <div class="item">views</div>
  <div class="children">
    <div class="item">layouts</div>
    <div class="children">
      <div class="item">app.hbs</div>
    </div>
    <div class="item">index.hbs</div>
  </div>
</div>

#### Rendering template dinamis

Jika logika aplikasi harus menentukan secara dinamis template mana yang akan dirender, gunakan decorator `@Res()` dan berikan nama view di dalam route handler, alih-alih di decorator `@Render()`:

> info **Petunjuk** Ketika Nest mendeteksi decorator `@Res()`, Nest akan meng-inject objek `response` spesifik library, yang dapat Anda gunakan untuk merender template secara dinamis. Lihat [referensi API Express](https://expressjs.com/en/api.html) untuk mempelajari lebih lanjut tentang objek `response`.

```typescript
@@filename(app.controller)
import { Get, Controller, Res, Render } from '@nestjs/common';
import type { Response } from 'express';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(private appService: AppService) {}

  @Get()
  root(@Res() res: Response) {
    return res.render(
      this.appService.getViewName(),
      { message: 'Hello world!' },
    );
  }
}
```

#### Contoh

Contoh yang berfungsi tersedia di [sampel 15-mvc](https://github.com/nestjs/nest/tree/master/sample/15-mvc).

#### Fastify

Seperti yang disebutkan pada bab [HTTP adapter](/http/performance), Anda dapat menggunakan HTTP provider mana pun yang kompatibel dengan Nest. Salah satu library tersebut adalah [Fastify](https://github.com/fastify/fastify). Untuk membuat aplikasi MVC dengan Fastify, instal package berikut:

```bash
$ npm i --save @fastify/static @fastify/view handlebars
```

Langkah berikutnya mengikuti proses yang hampir sama seperti pada Express, dengan sedikit perbedaan khusus platform. Setelah proses instalasi selesai, buka file `main.ts` dan perbarui isinya:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { NestFastifyApplication, FastifyAdapter } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { join } from 'node:path';
import Handlebars from 'handlebars';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );
  app.useStaticAssets({
    root: join(import.meta.dirname, '..', 'public'),
    prefix: '/public/',
  });
  app.setViewEngine({
    engine: {
      handlebars: Handlebars,
    },
    templates: join(import.meta.dirname, '..', 'views'),
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { join } from 'node:path';
import Handlebars from 'handlebars';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new FastifyAdapter());
  app.useStaticAssets({
    root: join(import.meta.dirname, '..', 'public'),
    prefix: '/public/',
  });
  app.setViewEngine({
    engine: {
      handlebars: Handlebars,
    },
    templates: join(import.meta.dirname, '..', 'views'),
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

API Fastify memiliki beberapa perbedaan, tetapi hasil akhir dari pemanggilan method ini tetap sama. Satu perbedaan yang menonjol adalah dengan Fastify, nama template yang Anda teruskan ke decorator `@Render()` harus menyertakan ekstensi file:

```typescript
@@filename(app.controller)
import { Get, Controller, Render } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  @Render('index.hbs')
  root() {
    return { message: 'Hello world!' };
  }
}
```

Sebagai alternatif, Anda dapat menggunakan decorator `@Res()` untuk meng-inject response secara langsung dan menentukan view yang ingin dirender, seperti ditunjukkan di bawah ini:

```typescript
import { Get, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';

@Get()
root(@Res() res: FastifyReply) {
  return res.view('index.hbs', { message: 'Hello world!' });
}
```

Saat aplikasi berjalan, buka browser Anda dan arahkan ke `http://localhost:3000`. Anda akan melihat pesan `Hello world!`.

#### Contoh

Contoh yang berfungsi tersedia di [sampel 17-mvc-fastify](https://github.com/nestjs/nest/tree/master/sample/17-mvc-fastify).
