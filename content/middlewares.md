### Middleware

Middleware adalah fungsi yang dipanggil **sebelum** route handler. Fungsi middleware memiliki akses ke objek [request](https://expressjs.com/en/4x/api.html#req) dan [response](https://expressjs.com/en/4x/api.html#res), serta ke fungsi middleware `next()` dalam siklus request-response aplikasi. Fungsi middleware **berikutnya** umumnya dilambangkan dengan variabel bernama `next`.

<figure><img class="illustrative-image" src="/assets/Middlewares_1.png" /></figure>

Secara default, middleware Nest setara dengan middleware [Express](https://expressjs.com/en/guide/using-middleware.html). Dokumentasi resmi Express menjelaskan kemampuan middleware sebagai berikut:

<blockquote class="external">
  Fungsi middleware dapat melakukan tugas-tugas berikut:
  <ul>
    <li>menjalankan kode apa pun.</li>
    <li>membuat perubahan pada objek request dan response.</li>
    <li>mengakhiri siklus request-response.</li>
    <li>memanggil fungsi middleware berikutnya dalam stack.</li>
    <li>jika fungsi middleware saat ini tidak mengakhiri siklus request-response, fungsi tersebut harus memanggil <code>next()</code> untuk
      meneruskan kontrol ke fungsi middleware berikutnya. Jika tidak, request akan dibiarkan menggantung.</li>
  </ul>
</blockquote>

Anda mengimplementasikan middleware kustom Nest baik sebagai fungsi maupun sebagai class dengan decorator `@Injectable()`. Sebuah class harus mengimplementasikan interface `NestMiddleware`, sementara sebuah fungsi tidak memiliki persyaratan khusus. Mari mulai dengan mengimplementasikan class middleware sederhana.

> warning **Peringatan** Express dan Fastify menangani middleware secara berbeda dan menyediakan signature method yang berbeda, sementara adapter Node menggunakan signature Express. Lihat bab [adapter HTTP](/http/performance#middleware) untuk detailnya.

```typescript
@@filename(logger.middleware)
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    console.log('Request...');
    next();
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class LoggerMiddleware {
  use(req, res, next) {
    console.log('Request...');
    next();
  }
}
```

#### Dependency injection

Middleware Nest sepenuhnya mendukung dependency injection. Seperti provider dan controller, class middleware dapat **menyuntikkan dependensi** yang tersedia di dalam module yang sama. Seperti biasa, dependensi disuntikkan melalui `constructor`.

#### Menerapkan middleware

Middleware tidak didaftarkan di dalam decorator `@Module()`. Sebaliknya, Anda mengaturnya di dalam method `configure()` pada class module. Module yang menyertakan middleware harus mengimplementasikan interface `NestModule`. Mari atur `LoggerMiddleware` pada level `AppModule`.

```typescript
@@filename(app.module)
import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';

@Module({
  imports: [CatsModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes('cats');
  }
}
@@switch
import { Module } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';

@Module({
  imports: [CatsModule],
})
export class AppModule {
  configure(consumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes('cats');
  }
}
```

Pada contoh di atas, `LoggerMiddleware` diterapkan pada route handler `/cats` yang didefinisikan di dalam `CatsController`. Untuk membatasi middleware pada method request tertentu, teruskan objek yang berisi `path` route dan `method` request ke method `forRoutes()`. Contoh di bawah mengimpor enum `RequestMethod` untuk mereferensikan method request yang diinginkan.

```typescript
@@filename(app.module)
import { Module, NestModule, RequestMethod, MiddlewareConsumer } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';

@Module({
  imports: [CatsModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes({ path: 'cats', method: RequestMethod.GET });
  }
}
@@switch
import { Module, RequestMethod } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';

@Module({
  imports: [CatsModule],
})
export class AppModule {
  configure(consumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes({ path: 'cats', method: RequestMethod.GET });
  }
}
```

> info **Petunjuk** Method `configure()` dapat bersifat asynchronous. Deklarasikan dengan `async` untuk melakukan `await` terhadap selesainya operasi asynchronous di dalam badan method.

> warning **Peringatan** Dengan adapter Express dan Node, Nest mendaftarkan body parser `json` dan `urlencoded` (`express.json()` dan `express.urlencoded()` pada Express, parser bawaan adapter pada Node) secara default. Untuk menyesuaikan parser ini melalui `MiddlewareConsumer`, nonaktifkan pengaturan default dengan menyetel opsi `bodyParser` ke `false` saat membuat aplikasi dengan `NestFactory.create()`.

#### Wildcard route

Middleware juga mendukung route berbasis pola. Misalnya, wildcard bernama (`*splat`) cocok dengan kombinasi karakter apa pun dalam sebuah route. Pada contoh berikut, middleware dijalankan untuk route mana pun yang diawali dengan `abcd/`, tidak peduli berapa banyak karakter yang mengikutinya.

```typescript
forRoutes({
  path: 'abcd/*splat',
  method: RequestMethod.ALL,
});
```

> info **Petunjuk** `splat` hanyalah nama parameter wildcard dan tidak memiliki arti khusus. Anda dapat menggunakan nama apa pun, misalnya, `*wildcard`.

Path route `'abcd/*splat'` cocok dengan `abcd/1`, `abcd/123`, `abcd/abc`, dan seterusnya. Path berbasis string menafsirkan tanda hubung (`-`) dan titik (`.`) secara literal. Namun, `abcd/` tanpa karakter tambahan tidak cocok. Untuk mencocokkannya juga, bungkus wildcard dalam kurung kurawal agar bersifat opsional:

```typescript
forRoutes({
  path: 'abcd/{*splat}',
  method: RequestMethod.ALL,
});
```

> warning **Peringatan** Path string biasa mencocokkan subpath secara berbeda di tiap adapter. Dengan Express dan adapter Node, `forRoutes('cats')` juga menjalankan middleware untuk subpath seperti `/cats/breed`. Dengan Fastify, ini hanya mencocokkan `/cats`. Untuk mencocokkan `/cats` dan subpath-nya pada setiap adapter, letakkan garis miring di dalam wildcard opsional: `forRoutes('cats{{ '{' }}/*splat&#125;')`.

#### Middleware consumer

`MiddlewareConsumer` adalah class pembantu yang menyediakan beberapa method bawaan untuk mengelola middleware. Semuanya dapat **dirantai (chained)** dalam [gaya fluent](https://en.wikipedia.org/wiki/Fluent_interface). Method `forRoutes()` menerima satu string, beberapa string, objek `RouteInfo`, satu class controller, atau beberapa class controller. Dalam sebagian besar kasus, Anda akan meneruskan daftar **controller** yang dipisahkan koma. Di bawah ini adalah contoh dengan satu controller:

```typescript
@@filename(app.module)
import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';
import { CatsController } from './cats/cats.controller.js';

@Module({
  imports: [CatsModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes(CatsController);
  }
}
@@switch
import { Module } from '@nestjs/common';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { CatsModule } from './cats/cats.module.js';
import { CatsController } from './cats/cats.controller.js';

@Module({
  imports: [CatsModule],
})
export class AppModule {
  configure(consumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes(CatsController);
  }
}
```

> info **Petunjuk** Method `apply()` menerima satu middleware atau beberapa argumen untuk menentukan <a href="/middleware#multiple-middleware">beberapa middleware</a>.

#### Mengecualikan route

Untuk **mengecualikan** route tertentu agar tidak dikenai middleware, gunakan method `exclude()`. Method ini menerima satu string, beberapa string, atau objek `RouteInfo` yang mengidentifikasi route yang akan dikecualikan:

```typescript
consumer
  .apply(LoggerMiddleware)
  .exclude(
    { path: 'cats', method: RequestMethod.GET },
    { path: 'cats', method: RequestMethod.POST },
    'cats/{*splat}',
  )
  .forRoutes(CatsController);
```

Dengan contoh di atas, `LoggerMiddleware` terikat ke semua route yang didefinisikan di dalam `CatsController` **kecuali** yang cocok dengan ketiga entri yang diteruskan ke method `exclude()`.

> info **Petunjuk** Method `exclude()` mendukung parameter wildcard menggunakan package [path-to-regexp](https://github.com/pillarjs/path-to-regexp#parameters).

Path yang diteruskan ke `exclude()` dideklarasikan tanpa [global prefix](/faq/global-prefix), yang ditambahkan Nest kecuali route tersebut dikecualikan darinya. Jika pengecualian cocok dengan path yang dikecualikan dari global prefix dan tidak memiliki parameter atau wildcard, middleware juga dilewati untuk path tersebut, yang disajikan tanpa prefix. Pencocokan ini mengikuti kepekaan huruf besar-kecil (case sensitivity) dari router.

```typescript
// main.ts
app.setGlobalPrefix('api', { exclude: ['health', 'health/ready'] });

// app.module.ts
consumer
  .apply(LoggerMiddleware)
  .exclude('health', 'health/*splat')
  .forRoutes('*splat');
```

Di sini, `health/*splat` juga melewati middleware untuk `/health/ready`. Ini tidak cocok dengan `/health` itu sendiri, sehingga `health` juga dicantumkan.

Path yang diawali dengan parameter, seperti `:lang/login`, dicocokkan dengan seluruh path dari request, termasuk global prefix dan versi, sehingga dapat mengecualikan lebih banyak route dari yang Anda perkirakan. Awali path dengan teks statis jika memungkinkan. Mulai NestJS v12.7, dari path yang diawali dengan wildcard, hanya satu wildcard tunggal (`*path` atau `{{ '{' }}*path{{ '}' }}`) yang dicocokkan tanpa global prefix dan versi.

#### Middleware fungsional

Class `LoggerMiddleware` yang selama ini kita gunakan sangat minimal: tidak memiliki member, tidak memiliki method tambahan, dan tidak memiliki dependensi. Middleware seperti ini dapat didefinisikan sebagai fungsi biasa alih-alih sebuah class. Jenis middleware ini disebut **middleware fungsional**. Mari kita ubah middleware logger dari sebuah class menjadi sebuah fungsi untuk mengilustrasikan perbedaannya:

```typescript
@@filename(logger.middleware)
import type { Request, Response, NextFunction } from 'express';

export function logger(req: Request, res: Response, next: NextFunction) {
  console.log('Request...');
  next();
}
@@switch
export function logger(req, res, next) {
  console.log('Request...');
  next();
}
```

Kemudian gunakan di dalam `AppModule`:

```typescript
@@filename(app.module)
consumer
  .apply(logger)
  .forRoutes(CatsController);
```

> info **Petunjuk** Pertimbangkan untuk menggunakan **middleware fungsional** setiap kali middleware Anda tidak memerlukan dependensi apa pun.

#### Beberapa middleware

Untuk mengikat beberapa middleware yang dieksekusi secara berurutan, teruskan daftar yang dipisahkan koma ke method `apply()`:

```typescript
consumer.apply(cors(), helmet(), logger).forRoutes(CatsController);
```

#### Middleware global

Untuk mengikat middleware ke setiap route yang terdaftar sekaligus, gunakan method `use()` dari instance `INestApplication`:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
app.use(logger);
await app.listen(process.env.PORT ?? 3000);
```

> info **Petunjuk** Middleware global yang didaftarkan dengan `app.use()` tidak dapat mengakses DI container, jadi gunakan [middleware fungsional](middleware#functional-middleware) di sana. Sebagai alternatif, gunakan middleware class dan ikat dengan `.forRoutes('*')` di dalam `AppModule` (atau module lainnya).

#### Penanganan error

Ketika middleware melempar exception, [lapisan exception](/exception-filters) milik Nest menangkapnya dan mengirimkan response yang sesuai, sama seperti yang dilakukannya untuk exception yang dilempar dari sebuah route handler. Pendekatan yang disarankan adalah melempar `HttpException` (atau subclass bawaan seperti `UnauthorizedException`):

```typescript
@@filename(auth.middleware)
import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    if (!req.headers.authorization) {
      throw new UnauthorizedException();
    }
    next();
  }
}
@@switch
import { Injectable, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class AuthMiddleware {
  use(req, res, next) {
    if (!req.headers.authorization) {
      throw new UnauthorizedException();
    }
    next();
  }
}
```

Jika middleware bersifat asinkron, deklarasikan `use()` sebagai `async` (atau kembalikan `Promise`) sehingga promise yang ditolak diteruskan ke lapisan exception:

```typescript
@@filename(auth.middleware)
@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(private readonly authService: AuthService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    const user = await this.authService.verify(req.headers.authorization);
    if (!user) {
      throw new UnauthorizedException();
    }
    req['user'] = user;
    next();
  }
}
```

Anda juga dapat meneruskan error ke `next()`. Ini berguna saat membungkus middleware bergaya Express yang sudah ada yang melaporkan kegagalan melalui callback:

```typescript
use(req: Request, res: Response, next: NextFunction) {
  if (!req.headers.authorization) {
    return next(new UnauthorizedException());
  }
  next();
}
```

> warning **Peringatan** Karena middleware berjalan sebelum route handler dipilih, hanya exception filter **global** (yang didaftarkan dengan `app.useGlobalFilters()` atau token `APP_FILTER`) yang menangkap exception yang dilempar dari middleware. Filter berlingkup method dan berlingkup controller tidak dipanggil, dan mengikat filter ke class middleware dengan `@UseFilters()` tidak didukung.

> info **Petunjuk** Middleware yang didaftarkan dengan `app.use()` ditangani oleh platform HTTP yang mendasarinya (Express atau Fastify), bukan oleh `MiddlewareModule` milik Nest. Sebaiknya lempar error (atau panggil `next(err)`) dari middleware yang diikat dengan `MiddlewareConsumer`, agar lapisan exception dapat memprosesnya.
