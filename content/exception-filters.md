### Exception filter

Nest dilengkapi dengan **lapisan exception** bawaan yang memproses semua exception yang tidak tertangani yang muncul saat request atau pesan masuk sedang diproses. Ketika kode aplikasi Anda tidak menangani suatu exception, lapisan ini akan menangkapnya dan secara otomatis mengirimkan response yang sesuai serta ramah pengguna.

<figure>
  <img class="illustrative-image" src="/assets/Filter_1.png" />
</figure>

Secara bawaan, hal ini dilakukan oleh **global exception filter** bawaan, yang menangani exception bertipe `HttpException` (dan subclass-nya). Ketika sebuah exception **tidak dikenali** (bukan `HttpException` maupun class yang mewarisi `HttpException`), exception filter bawaan menghasilkan response JSON default berikut:

```json
{
  "statusCode": 500,
  "message": "Internal server error"
}
```

> info **Petunjuk** Global exception filter secara parsial mendukung library `http-errors`. Error yang dilempar yang membawa property `statusCode` dan `message` dengan bentuk yang dihasilkan oleh library tersebut akan dikirim kembali dengan nilai-nilai tersebut, alih-alih response `InternalServerErrorException` default untuk exception yang tidak dikenali. Mulai NestJS v12.2, jika property `expose` pada error bernilai `false`, response akan membawa frasa alasan standar untuk status code-nya (misalnya, `Bad Gateway`) alih-alih pesan error tersebut. `http-errors` mengatur `expose` menjadi `false` untuk status code 500 ke atas, jadi teruskan `expose: true` ke `createError()` ketika pesan dari error 5xx memang ditujukan untuk klien.

#### Melempar exception standar

Nest menyediakan class `HttpException` bawaan yang diekspos dari package `@nestjs/common`. Untuk API REST dan GraphQL berbasis HTTP pada umumnya, praktik terbaiknya adalah mengirimkan objek response HTTP standar ketika kondisi error tertentu terjadi.

Sebagai contoh, `CatsController` memiliki method `findAll()` (sebuah route handler `GET`). Mari kita asumsikan bahwa route handler ini melempar sebuah exception. Untuk mendemonstrasikannya, kita akan menuliskannya secara langsung sebagai berikut:

```typescript
@@filename(cats.controller)
@Get()
async findAll() {
  throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
}
```

> info **Petunjuk** `HttpStatus` adalah enum pembantu yang diimpor dari package `@nestjs/common`.

Ketika klien memanggil endpoint ini, response-nya terlihat seperti ini:

```json
{
  "statusCode": 403,
  "message": "Forbidden"
}
```

Konstruktor `HttpException` menerima dua argumen wajib yang menentukan response:

- Argumen `response` mendefinisikan body response JSON. Nilainya dapat berupa `string` atau `object`, seperti dijelaskan di bawah ini.
- Argumen `status` mendefinisikan [kode status HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status).

Secara default, body response JSON berisi dua property:

- `statusCode`: secara default mengikuti kode status HTTP yang diberikan pada argumen `status`
- `message`: deskripsi singkat mengenai error HTTP berdasarkan `status`

Untuk menimpa bagian pesan saja dari body response JSON, berikan string pada argumen `response`. Untuk menimpa seluruh body response JSON, teruskan sebuah objek pada argumen `response`. Nest melakukan serialisasi terhadap objek tersebut dan mengembalikannya sebagai body response JSON.

> info **Petunjuk** Sebuah instance `Error` yang diteruskan sebagai argumen `response` tidak diserialisasi ke dalam body response. Sebagai gantinya, Nest mengirimkan body default `{{ '{' }} statusCode, message {{ '}' }}` untuk status tersebut, sehingga property dari error tidak terekspos ke klien. Untuk menyimpan error asli guna keperluan logging, teruskan sebagai `cause`. Hal ini hanya berlaku untuk argumen `response` itu sendiri: error yang bersarang di dalam objek response, seperti `{{ '{' }} message: 'Payment failed', error {{ '}' }}`, tetap diserialisasi seperti nilai lainnya, dan beberapa error menyerialisasi sangat banyak data (`AxiosError` menyertakan header request dan stack trace). Teruskan error semacam itu sebagai `cause` juga.

Argumen konstruktor kedua, `status`, harus berupa kode status HTTP yang valid. Praktik terbaiknya adalah menggunakan enum `HttpStatus` yang diimpor dari `@nestjs/common`.

Argumen konstruktor **ketiga** yang bersifat opsional, `options`, dapat digunakan untuk memberikan error [cause](https://nodejs.org/en/blog/release/v16.9.0/#error-cause). Objek `cause` tidak diserialisasi ke dalam objek response, tetapi berguna untuk logging, karena memberikan informasi tentang error internal yang menyebabkan `HttpException` dilempar.

Berikut adalah contoh yang menimpa seluruh body response dan menyediakan error cause:

```typescript
@@filename(cats.controller)
@Get()
async findAll() {
  try {
    await this.service.findAll();
  } catch (error) {
    throw new HttpException({
      status: HttpStatus.FORBIDDEN,
      error: 'This is a custom message',
    }, HttpStatus.FORBIDDEN, {
      cause: error
    });
  }
}
```

Response-nya kemudian terlihat seperti ini:

```json
{
  "status": 403,
  "error": "This is a custom message"
}
```

#### Logging exception

Secara default, exception filter tidak mencatat exception bawaan seperti `HttpException` (dan exception apa pun yang mewarisinya). Exception ini diperlakukan sebagai bagian dari alur aplikasi normal, sehingga tidak muncul di konsol. Hal yang sama berlaku untuk `WsException` dan `RpcException` dalam konteksnya masing-masing.

`HttpException` mewarisi class `IntrinsicException`, yang diekspor dari package `@nestjs/common`. Exception filter bawaan tidak pernah mencatat instance dari `IntrinsicException`, dan itulah cara mereka membedakan exception yang merupakan bagian dari operasi normal dari yang bukan.

Untuk mencatat exception ini, buat exception filter kustom, seperti yang dijelaskan pada bagian [Exception filter](#exception-filter) di bawah ini.

#### Melacak error di produksi

Sebuah exception filter menentukan apa yang dilihat oleh *klien*. Dengan sendirinya, filter tidak memberi tahu Anda bahwa sebuah `TypeError` mulai muncul di `OrdersService` dua belas menit yang lalu, pada 4% transaksi checkout, hanya untuk pelanggan yang keranjangnya berisi item diskon. Filter juga tidak memberi tahu Anda baris mana yang melempar error tersebut.

Pendekatan yang biasa dilakukan adalah mencatat stack trace dan mencarinya nanti, yang memiliki kekurangan: stack trace di dalam file log menunjuk ke hasil kompilasi (`/var/app/current/dist/orders/orders.service.js:35`), tidak membawa konteks kode sumber, dan tidak memberi tahu Anda apakah ini kemunculan pertama atau yang kesepuluh ribu.

[NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') memperlakukan error yang tidak tertangani sebagai objek kelas satu alih-alih sekadar baris log. Setiap error yang mencapai lapisan exception ditangkap bersama dengan request yang menyebabkannya, dan:

- **Stack trace disertai kode sumber.** Frame diresolusi melalui source map Anda kembali ke `src/orders/orders.service.ts:35`, dan baris-baris di sekitarnya ditampilkan secara inline, sehingga Anda dapat membaca kode yang gagal di kartu error tanpa melakukan clone apa pun.
- **Kemunculan dikelompokkan menjadi defect.** Error dengan class dan bentuk stack yang sama digabungkan ke dalam satu grup ber-fingerprint dengan jumlah kemunculan, timestamp pertama kali terlihat dan terakhir kali terlihat, serta rilis yang memperkenalkannya. "New since v2.4.1" adalah fakta yang Anda baca langsung di halaman alih-alih menyimpulkannya.
- **Kegagalan tetap menyimpan konteksnya.** Trace tempat error tersebut berada, pengguna yang mengalaminya, log yang ditulis selama request tersebut, dan span yang berjalan sebelum error dilempar semuanya dilampirkan, sehingga Anda dapat melihat apa yang sedang dilakukan request saat gagal.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/error-with-source.webp" alt="Error card with source context" /></figure>

Karena error tersebut sudah membawa kodenya sendiri, Anda dapat menyerahkannya ke coding agent dalam satu klik: **Copy agent prompt** mengemas error, stack trace yang telah dipangkas beserta baris sumbernya, span yang lambat, dan log di sekitarnya ke dalam prompt mandiri untuk Claude Code, Cursor, atau tool lain yang membuka repository Anda.

Hal ini melengkapi filter yang dijelaskan pada bab ini alih-alih menggantikannya: filter membentuk response, sementara instrumentasi mencatat apa yang terjadi dalam perjalanan menuju ke sana. Lihat [Pemantauan error](/observability/error-monitoring) untuk semua yang ditangkap SDK mengenai kegagalan, bab [Observabilitas](/observability/overview) untuk penyiapan, dan [Dashboard](/observability/dashboard#issue) untuk mengubah error yang berulang menjadi issue terlacak yang memverifikasi perbaikannya sendiri.

#### Exception kustom

Dalam sebagian besar kasus, Anda tidak perlu menulis exception kustom dan dapat menggunakan exception HTTP bawaan Nest yang dijelaskan di bagian berikutnya. Jika Anda memang memerlukan exception kustom, merupakan praktik yang baik untuk membuat **hierarki exception** Anda sendiri, di mana exception kustom Anda mewarisi dari class dasar `HttpException`. Dengan begitu, Nest akan mengenali exception Anda dan secara otomatis menangani response error-nya. Mari kita implementasikan exception kustom tersebut:

```typescript
@@filename(forbidden.exception)
export class ForbiddenException extends HttpException {
  constructor() {
    super('Forbidden', HttpStatus.FORBIDDEN);
  }
}
```

Karena `ForbiddenException` memperluas class dasar `HttpException`, exception ini bekerja dengan exception handler bawaan, sehingga kita dapat menggunakannya di dalam method `findAll()`.

```typescript
@@filename(cats.controller)
@Get()
async findAll() {
  throw new ForbiddenException();
}
```

#### Exception HTTP bawaan

Nest menyediakan serangkaian exception standar yang mewarisi dari class dasar `HttpException`. Exception-exception tersebut diekspos dari package `@nestjs/common` dan merepresentasikan banyak exception HTTP yang paling umum:

- `BadRequestException`
- `UnauthorizedException`
- `NotFoundException`
- `ForbiddenException`
- `NotAcceptableException`
- `RequestTimeoutException`
- `ConflictException`
- `GoneException`
- `HttpVersionNotSupportedException`
- `PayloadTooLargeException`
- `UnsupportedMediaTypeException`
- `UnprocessableEntityException`
- `InternalServerErrorException`
- `NotImplementedException`
- `ImATeapotException`
- `MethodNotAllowedException`
- `MisdirectedException`
- `BadGatewayException`
- `ServiceUnavailableException`
- `GatewayTimeoutException`
- `PreconditionFailedException`

Semua exception bawaan juga dapat menyertakan `cause` error dan deskripsi error melalui parameter `options`:

```typescript
throw new BadRequestException('Something bad happened', {
  cause: new Error(),
  description: 'Some error description',
});
```

Response-nya kemudian akan terlihat seperti ini:

```json
{
  "message": "Something bad happened",
  "error": "Some error description",
  "statusCode": 400
}
```

#### Kode error yang dapat dibaca mesin

`status` dan `message` pada sebuah exception sudah cukup baik dalam mendeskripsikan error bagi manusia, tetapi kurang nyaman bagi klien untuk dijadikan dasar percabangan logika. Beberapa kegagalan yang berbeda, seperti email yang tidak valid dan kata sandi yang lemah, semuanya dapat muncul sebagai `400 Bad Request`, sehingga memaksa klien mengurai string pesan yang dapat dibaca manusia untuk membedakannya.

Untuk menghindari hal tersebut, teruskan `errorCode` melalui parameter `options`. Ini adalah pengenal yang stabil dan dapat dibaca mesin yang diserialisasikan ke dalam body response:

```typescript
throw new BadRequestException('Password is too weak', {
  errorCode: 'WEAK_PASSWORD',
});
```

Response kemudian membawa kode tersebut bersama dengan field-field seperti biasa:

```json
{
  "message": "Password is too weak",
  "error": "Bad Request",
  "statusCode": 400,
  "errorCode": "WEAK_PASSWORD"
}
```

`errorCode` bersifat opsional dan dapat digabungkan dengan `cause` dan `description`. Ini juga tersedia pada `HttpException` itu sendiri, sehingga exception kustom juga dapat mengaturnya:

```typescript
throw new HttpException(
  'Forbidden',
  HttpStatus.FORBIDDEN,
  { errorCode: 'ACCOUNT_SUSPENDED' },
);
```

> info **Petunjuk** Berbeda dengan `cause`, yang ditujukan untuk pencatatan log dan tidak pernah diserialisasikan, `errorCode` merupakan bagian dari body response dan dimaksudkan untuk dikonsumsi oleh klien.

#### Exception filter

Exception filter bawaan menangani banyak kasus secara otomatis, tetapi Anda mungkin menginginkan **kontrol penuh** atas lapisan exception, misalnya untuk menambahkan pencatatan log atau menggunakan schema JSON yang berbeda berdasarkan faktor dinamis. **Exception filter** dirancang khusus untuk tujuan ini. Filter ini memungkinkan Anda mengontrol alur eksekusi secara tepat dan isi response yang dikirim kembali ke klien.

Mari kita buat exception filter yang menangkap exception yang merupakan instance dari class `HttpException` dan mengimplementasikan logika response kustom untuknya. Untuk melakukannya, kita memerlukan akses ke objek platform `Request` dan `Response` yang mendasarinya. Kita akan menggunakan objek `Request` untuk mengekstrak `url` asli dan menyertakannya dalam response, serta objek `Response` untuk mengambil kontrol langsung atas response yang dikirim menggunakan method `response.json()`.

```typescript
@@filename(http-exception.filter)
import { ExceptionFilter, Catch, ArgumentsHost, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const status = exception.getStatus();

    response
      .status(status)
      .json({
        statusCode: status,
        timestamp: new Date().toISOString(),
        path: request.url,
      });
  }
}
@@switch
import { Catch, HttpException } from '@nestjs/common';

@Catch(HttpException)
export class HttpExceptionFilter {
  catch(exception, host) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();
    const status = exception.getStatus();

    response
      .status(status)
      .json({
        statusCode: status,
        timestamp: new Date().toISOString(),
        path: request.url,
      });
  }
}
```

> info **Petunjuk** Semua exception filter harus mengimplementasikan interface generik `ExceptionFilter<T>`. Hal ini mengharuskan Anda menyediakan method `catch(exception: T, host: ArgumentsHost)` dengan tanda tangan (signature) yang ditentukan. `T` menunjukkan tipe exception.

> warning **Peringatan** Jika Anda menggunakan `@nestjs/platform-fastify`, gunakan `response.send()` sebagai pengganti `response.json()`, dan impor tipe yang sesuai dari `fastify`. Dengan `@nestjs/platform-node`, contoh ini berfungsi tanpa perubahan.

Decorator `@Catch(HttpException)` mengikat metadata yang diperlukan ke exception filter, memberi tahu Nest bahwa filter ini khusus mencari exception bertipe `HttpException` dan tidak yang lain. Decorator `@Catch()` menerima satu parameter atau daftar yang dipisahkan koma, sehingga memungkinkan Anda menyiapkan filter untuk beberapa tipe exception sekaligus.

#### Host argumen

Mari kita lihat parameter dari method `catch()`. Parameter `exception` adalah objek exception yang sedang diproses. Parameter `host` adalah objek `ArgumentsHost`, sebuah utilitas yang memberi Anda akses ke argumen yang diteruskan ke handler asli, dalam konteks apa pun handler tersebut dipanggil. Pada contoh kode di atas, kita menggunakan method bantuannya untuk mendapatkan objek `Request` dan `Response` dari request tempat exception tersebut berasal. `ArgumentsHost` dibahas secara lengkap pada [bab execution context](/fundamentals/execution-context).

Alasan di balik tingkat abstraksi ini adalah karena `ArgumentsHost` bekerja di setiap konteks: konteks server HTTP yang digunakan di sini, tetapi juga microservices dan WebSockets. Bab execution context menunjukkan cara mengakses <a href="/fundamentals/execution-context#host-handler-arguments">argumen yang mendasarinya</a> untuk konteks **apa pun** melalui objek yang sama, yang memungkinkan Anda menulis satu exception filter yang beroperasi di semua konteks tersebut.

<app-banner-courses></app-banner-courses>

#### Mengikat filter

Mari kita ikat `HttpExceptionFilter` baru kita ke method `create()` pada `CatsController`.

```typescript
@@filename(cats.controller)
@Post()
@UseFilters(new HttpExceptionFilter())
async create(@Body() createCatDto: CreateCatDto) {
  throw new ForbiddenException();
}
@@switch
@Post()
@UseFilters(new HttpExceptionFilter())
@Bind(Body())
async create(createCatDto) {
  throw new ForbiddenException();
}
```

> info **Petunjuk** Decorator `@UseFilters()` diimpor dari package `@nestjs/common`.

Seperti decorator `@Catch()`, `@UseFilters()` menerima satu instance filter atau daftar instance filter yang dipisahkan koma. Di sini, kita membuat instance `HttpExceptionFilter` secara langsung. Sebagai alternatif, Anda dapat meneruskan class-nya (bukan instance), yang menyerahkan instansiasi kepada framework dan mengaktifkan **dependency injection**.

```typescript
@@filename(cats.controller)
@Post()
@UseFilters(HttpExceptionFilter)
async create(@Body() createCatDto: CreateCatDto) {
  throw new ForbiddenException();
}
@@switch
@Post()
@UseFilters(HttpExceptionFilter)
@Bind(Body())
async create(createCatDto) {
  throw new ForbiddenException();
}
```

> info **Petunjuk** Utamakan mengikat filter menggunakan class daripada instance jika memungkinkan. Hal ini mengurangi **penggunaan memori**, karena Nest dapat menggunakan kembali instance dari class yang sama di seluruh module Anda.

Pada contoh di atas, `HttpExceptionFilter` hanya diterapkan pada route handler `create()`, sehingga cakupan filternya adalah level method. Exception filter dapat dicakup pada beberapa tingkat berbeda: level method (method dari controller, resolver, atau gateway), level controller, atau level global. Misalnya, untuk menyiapkan filter bercakupan controller, lakukan hal berikut:

```typescript
@@filename(cats.controller)
@Controller()
@UseFilters(new HttpExceptionFilter())
export class CatsController {}
```

Ini menyiapkan `HttpExceptionFilter` untuk setiap route handler yang didefinisikan di dalam `CatsController`.

Untuk membuat filter bercakupan global, lakukan hal berikut:

```typescript
@@filename(main)
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

> warning **Peringatan** Method `useGlobalFilters()` tidak menyiapkan filter untuk gateway atau aplikasi hibrida.

Filter bercakupan global digunakan di seluruh aplikasi, untuk setiap controller dan setiap route handler. Dalam hal dependency injection, filter global yang didaftarkan dari luar module mana pun (dengan `useGlobalFilters()`, seperti pada contoh di atas) tidak dapat menyuntikkan dependensi, karena hal ini terjadi di luar konteks module mana pun. Untuk mengatasinya, Anda dapat mendaftarkan filter bercakupan global **secara langsung dari module mana pun** menggunakan konstruksi berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

@Module({
  providers: [
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
})
export class AppModule {}
```

> info **Petunjuk** Saat Anda menggunakan pendekatan ini untuk melakukan dependency injection pada filter, filter tersebut bersifat global terlepas dari module tempat konstruksi ini digunakan. Daftarkan di module tempat filter (`HttpExceptionFilter` pada contoh di atas) didefinisikan. Selain itu, `useClass` bukan satu-satunya cara untuk mendaftarkan provider kustom. Pelajari lebih lanjut mengenai [provider kustom](/fundamentals/custom-providers).

> info **Petunjuk** Exception yang dilemparkan dari [middleware](/middleware#error-handling) juga diproses oleh lapisan exception. Karena middleware berjalan sebelum route handler dipilih, hanya exception filter **global** yang diterapkan (`app.useGlobalFilters()` atau `APP_FILTER`). Pengikatan `@UseFilters()` bercakupan method dan bercakupan controller tidak akan dipanggil.

Anda dapat mendaftarkan sebanyak mungkin filter yang diperlukan dengan teknik ini dengan menambahkan masing-masing filter ke dalam array `providers`.

#### Menangkap semuanya

Untuk menangkap **setiap** exception yang tidak tertangani, apa pun tipenya, biarkan daftar parameter decorator `@Catch()` tetap kosong, yaitu `@Catch()`.

> warning **Peringatan** "Setiap exception yang tidak tertangani" di sini berarti setiap exception yang merambat keluar dari rantai handler sebuah request: middleware, guard, interceptor, pipe, dan route handler itu sendiri. Lapisan exception membungkus pemanggilan tersebut, sehingga hanya melihat error yang kembali melaluinya. Filter catch-all **bukan** pengganti untuk `process.on('uncaughtException')` dan `process.on('unhandledRejection')`. Error yang dilemparkan dari callback `setTimeout`, dari listener suatu event yang dipancarkan di luar handler, atau dari promise yang tidak pernah di-await akan keluar dari request yang memulainya, sehingga tidak ada filter yang dipanggil. Error-error tersebut tetap membuat proses crash atau tidak stabil dan harus ditangani pada tingkat proses, sebagaimana dijelaskan dalam [dokumentasi Node.js](https://nodejs.org/api/process.html#event-uncaughtexception).

Contoh di bawah ini bersifat agnostik terhadap platform: filter ini mengirimkan response melalui [HTTP adapter](./faq/http-adapter) alih-alih menggunakan objek `Request` dan `Response` khusus platform secara langsung, sehingga filter yang sama berfungsi baik dengan Express maupun Fastify.

```typescript
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

@Catch()
export class CatchEverythingFilter implements ExceptionFilter {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    // In certain situations `httpAdapter` might not be available in the
    // constructor, so resolve it here.
    const { httpAdapter } = this.httpAdapterHost;

    const ctx = host.switchToHttp();

    const httpStatus =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const responseBody = {
      statusCode: httpStatus,
      timestamp: new Date().toISOString(),
      path: httpAdapter.getRequestUrl(ctx.getRequest()),
    };

    httpAdapter.reply(ctx.getResponse(), responseBody, httpStatus);
  }
}
```

> warning **Peringatan** Saat menggabungkan filter catch-everything dengan filter yang terikat pada tipe exception tertentu, deklarasikan filter catch-everything **terlebih dahulu**, agar filter yang lebih spesifik tetap dapat menangani tipe yang terikat padanya.

#### Pewarisan

Biasanya, Anda akan membuat exception filter yang sepenuhnya dikustomisasi sesuai dengan kebutuhan aplikasi Anda. Namun, dalam beberapa kasus Anda mungkin ingin memperluas **exception filter global** bawaan dan menimpa perilakunya hanya pada kondisi tertentu.

Untuk mendelegasikan pemrosesan exception ke filter dasar, perluas `BaseExceptionFilter` dan panggil method `catch()` yang diwarisi.

```typescript
@@filename(all-exceptions.filter)
import { Catch, ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    super.catch(exception, host);
  }
}
@@switch
import { Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  catch(exception, host) {
    super.catch(exception, host);
  }
}
```

> warning **Peringatan** Filter bercakupan method dan bercakupan controller yang memperluas `BaseExceptionFilter` sebaiknya tidak diinstansiasi dengan `new`. Sebaliknya, biarkan framework menginstansiasinya secara otomatis.

Filter global **dapat** memperluas filter dasar melalui salah satu dari dua cara.

Cara pertama adalah dengan meneruskan referensi `HttpAdapter` ke constructor saat menginstansiasi filter global kustom:

```typescript
async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new AllExceptionsFilter(httpAdapter));

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Cara kedua adalah dengan mendaftarkan filter menggunakan token `APP_FILTER`, <a href="exception-filters#binding-filters">seperti yang ditunjukkan sebelumnya</a>.
