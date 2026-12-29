### Interceptor

Interceptor adalah sebuah class yang dianotasi dengan decorator `@Injectable()` yang mengimplementasikan interface `NestInterceptor`.

<figure><img class="illustrative-image" src="/assets/Interceptors_1.png" /></figure>

Interceptor menawarkan serangkaian kemampuan yang terinspirasi oleh teknik [Aspect Oriented Programming](https://en.wikipedia.org/wiki/Aspect-oriented_programming) (AOP). Interceptor memungkinkan Anda untuk:

- mengikat logika tambahan sebelum atau sesudah eksekusi method
- mengubah hasil yang dikembalikan dari sebuah fungsi
- mengubah exception yang dilempar dari sebuah fungsi
- memperluas perilaku dasar fungsi
- menimpa sepenuhnya sebuah fungsi tergantung pada kondisi tertentu (misalnya, untuk keperluan caching)

#### Dasar-dasar

Setiap interceptor mengimplementasikan method `intercept()`, yang menerima dua argumen. Argumen pertama adalah instance `ExecutionContext` (objek yang persis sama seperti pada [guard](/guards)). `ExecutionContext` memperluas `ArgumentsHost`, yang telah kita bahas pada bab exception filter. Di sana, kita melihat bahwa ia merupakan pembungkus di sekitar argumen yang diteruskan ke handler asli, dan berisi array argumen yang berbeda tergantung pada jenis aplikasi. Lihat bab [exception filter](/exception-filters#host-argumen) untuk informasi lebih lanjut mengenai topik ini.

#### Execution context

Dengan memperluas `ArgumentsHost`, `ExecutionContext` menambahkan beberapa method pembantu yang menyediakan detail tambahan tentang proses eksekusi saat ini. Detail ini membantu Anda membangun interceptor yang lebih generik yang bekerja di berbagai controller, method, dan execution context. Lihat bab [execution context](/fundamentals/execution-context) untuk mempelajari lebih lanjut tentang `ExecutionContext`.

#### Call handler

Argumen kedua adalah `CallHandler`. Interface `CallHandler` menyediakan method `handle()`, yang Anda gunakan untuk memanggil method route handler pada suatu titik di dalam interceptor Anda. Jika Anda tidak memanggil `handle()` dalam implementasi method `intercept()`, method route handler tidak akan dieksekusi sama sekali.

Ini berarti bahwa method `intercept()` secara efektif **membungkus** stream request/response. Hasilnya, Anda dapat mengimplementasikan logika kustom **baik sebelum maupun sesudah** eksekusi route handler akhir. Menjalankan kode **sebelum** handler sangat mudah: letakkan sebelum pemanggilan `handle()`. Untuk menindaklanjuti apa yang terjadi setelahnya, gunakan `Observable` yang dikembalikan oleh `handle()`: Anda dapat menerapkan operator [RxJS](https://github.com/ReactiveX/rxjs) padanya untuk memanipulasi response lebih lanjut. Dalam terminologi Aspect Oriented Programming, pemanggilan route handler (yaitu, memanggil `handle()`) disebut [Pointcut](https://en.wikipedia.org/wiki/Pointcut), yang menandakan bahwa itulah titik di mana logika tambahan kita disisipkan.

Sebagai contoh, pertimbangkan request `POST /cats` yang masuk. Request ini ditujukan ke handler `create()` yang didefinisikan di dalam `CatsController`. Jika sebuah interceptor yang tidak memanggil `handle()` dijalankan di mana pun di sepanjang alurnya, method `create()` tidak akan dieksekusi. Begitu `handle()` dipanggil dan `Observable` yang dikembalikannya di-subscribe (Nest men-subscribe stream yang dikembalikan oleh method `intercept()` Anda), handler `create()` akan dipicu. Saat hasil handler mengalir melalui stream, Anda dapat menerapkan operasi tambahan padanya sebelum hasil akhir dikembalikan ke pemanggil.

<app-banner-observe></app-banner-observe>

#### Intersepsi aspek

Kasus penggunaan pertama yang akan kita lihat adalah menggunakan interceptor untuk mencatat interaksi pengguna (misalnya, menyimpan panggilan pengguna, mengirimkan event secara async, atau menghitung timestamp). Contoh berikut menunjukkan `LoggingInterceptor` sederhana:

```typescript
@@filename(logging.interceptor)
import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    console.log('Before...');

    const now = Date.now();
    return next
      .handle()
      .pipe(
        tap(() => console.log(`After... ${Date.now() - now}ms`)),
      );
  }
}
@@switch
import { Injectable } from '@nestjs/common';
import { tap } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor {
  intercept(context, next) {
    console.log('Before...');

    const now = Date.now();
    return next
      .handle()
      .pipe(
        tap(() => console.log(`After... ${Date.now() - now}ms`)),
      );
  }
}
```

> info **Petunjuk** `NestInterceptor<T, R>` adalah interface generik dengan `T` sebagai tipe nilai yang dipancarkan oleh `Observable<T>` yang dikembalikan oleh `next.handle()` (stream response), dan `R` sebagai tipe nilai yang dipancarkan oleh `Observable<R>` yang dikembalikan oleh `intercept()`.

> warning **Perhatian** Interceptor, seperti halnya controller, provider, guard, dan sebagainya, dapat **menyuntikkan dependensi** melalui `constructor`-nya.

Karena `handle()` mengembalikan `Observable` RxJS, Anda dapat memilih dari berbagai operator untuk memanipulasi stream. Contoh di atas menggunakan operator `tap()`, yang memanggil fungsi pencatatan kita ketika stream memancarkan hasil dari route handler, tanpa mengganggu siklus response lainnya. Perhatikan bahwa fungsi ini tidak dipanggil jika route handler melempar exception; untuk menjalankan logika dalam kasus tersebut juga, teruskan objek observer dengan callback `error` ke `tap()`, atau gunakan operator `finalize()`.

> info **Petunjuk** Mengukur waktu handler secara manual seperti di atas adalah versi minimal dari apa yang dilakukan oleh APM. [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') mencatat pengukuran yang sama untuk setiap controller, provider, dan consumer antrean, tanpa interceptor yang perlu ditulis atau diikat. Alat ini juga mencatat waktu yang dihabiskan masing-masing secara mandiri, dengan mengurangi semua waktu yang dihabiskan untuk menunggu (await). Lihat bab [Observabilitas](/observability/overview).

#### Mengikat interceptor

Untuk menyiapkan interceptor, gunakan decorator `@UseInterceptors()`. Seperti [pipe](/pipes) dan [guard](/guards), interceptor dapat memiliki cakupan controller, cakupan method, atau cakupan global.

```typescript
@@filename(cats.controller)
@UseInterceptors(LoggingInterceptor)
export class CatsController {}
```

> info **Petunjuk** Decorator `@UseInterceptors()` diimpor dari package `@nestjs/common`.

Dengan konstruksi di atas, setiap route handler yang didefinisikan dalam `CatsController` menggunakan `LoggingInterceptor`. Ketika klien memanggil endpoint `GET /cats`, Anda akan melihat keluaran berikut di standard output:

```typescript
Before...
After... 1ms
```

Perhatikan bahwa kita meneruskan class `LoggingInterceptor` (bukan instance), sehingga menyerahkan tanggung jawab instansiasi kepada framework dan memungkinkan dependency injection. Seperti halnya pipe, guard, dan exception filter, Anda juga dapat meneruskan instance langsung:

```typescript
@@filename(cats.controller)
@UseInterceptors(new LoggingInterceptor())
export class CatsController {}
```

Konstruksi di atas melampirkan interceptor ke setiap handler yang dideklarasikan oleh controller ini. Untuk membatasi interceptor pada satu method saja, terapkan decorator pada **tingkat method**.

Untuk menyiapkan interceptor global, gunakan method `useGlobalInterceptors()` dari instance aplikasi Nest:

```typescript
const app = await NestFactory.create(AppModule);
app.useGlobalInterceptors(new LoggingInterceptor());
```

Interceptor global berlaku untuk setiap controller dan setiap route handler dalam aplikasi. Namun, interceptor global yang didaftarkan di luar module mana pun (dengan `useGlobalInterceptors()`, seperti pada contoh di atas) tidak dapat menyuntikkan dependensi, karena pendaftaran terjadi di luar konteks module mana pun. Untuk mengatasi hal ini, daftarkan interceptor **secara langsung dari module mana pun** menggunakan konstruksi berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

@Module({
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
  ],
})
export class AppModule {}
```

> info **Petunjuk** Saat Anda menggunakan pendekatan ini untuk melakukan dependency injection bagi interceptor, interceptor tersebut bersifat global terlepas dari module tempat Anda mendaftarkannya. Kami merekomendasikan untuk mendaftarkannya di module tempat interceptor (`LoggingInterceptor` pada contoh di atas) didefinisikan. Selain itu, `useClass` bukan satu-satunya cara untuk mendaftarkan provider kustom. Lihat [Provider kustom](/fundamentals/custom-providers) untuk mempelajari lebih lanjut.

#### Pemetaan response

Stream yang dikembalikan oleh `handle()` berisi nilai yang **dikembalikan** dari route handler, sehingga Anda dapat mengubahnya dengan operator `map()` dari RxJS.

> warning **Peringatan** Pemetaan response tidak berfungsi dengan strategi response khusus library, yaitu ketika route handler menyuntikkan objek response dengan `@Res()` dan mengirimkan response sendiri. Untuk menggabungkan keduanya, aktifkan opsi `passthrough` (lihat [Pendekatan khusus library](/controllers#pendekatan-khusus-library)).

Mari kita buat `TransformInterceptor` yang memodifikasi setiap response secara sederhana untuk mendemonstrasikan prosesnya. Interceptor ini menggunakan operator `map()` dari RxJS untuk menetapkan objek response ke property `data` dari objek yang baru dibuat, lalu mengembalikan objek baru tersebut ke klien.

```typescript
@@filename(transform.interceptor)
import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface Response<T> {
  data: T;
}

@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<T, Response<T>> {
  intercept(context: ExecutionContext, next: CallHandler): Observable<Response<T>> {
    return next.handle().pipe(map(data => ({ data })));
  }
}
@@switch
import { Injectable } from '@nestjs/common';
import { map } from 'rxjs/operators';

@Injectable()
export class TransformInterceptor {
  intercept(context, next) {
    return next.handle().pipe(map(data => ({ data })));
  }
}
```

> info **Petunjuk** Method `intercept()` dapat bersifat sinkron atau asinkron. Deklarasikan sebagai `async` jika Anda perlu melakukan await terhadap sesuatu sebelum mengembalikan stream.

Dengan interceptor ini terikat, request `GET /cats` yang route handler-nya mengembalikan array kosong `[]` akan menghasilkan response berikut:

```json
{
  "data": []
}
```

Interceptor sangat cocok untuk membangun solusi yang dapat digunakan kembali bagi kebutuhan yang mencakup seluruh aplikasi. Misalnya, bayangkan Anda perlu mengganti setiap nilai response `null` dengan string kosong `''`. Anda dapat melakukannya dengan satu baris kode, dan mengikat interceptor secara global sehingga setiap handler yang terdaftar menggunakannya secara otomatis.

```typescript
@@filename()
import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class ExcludeNullInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    return next
      .handle()
      .pipe(map(value => value === null ? '' : value ));
  }
}
@@switch
import { Injectable } from '@nestjs/common';
import { map } from 'rxjs/operators';

@Injectable()
export class ExcludeNullInterceptor {
  intercept(context, next) {
    return next
      .handle()
      .pipe(map(value => value === null ? '' : value ));
  }
}
```

#### Pemetaan exception

Kasus penggunaan lain adalah menimpa exception yang dilempar dengan operator `catchError()` dari RxJS:

```typescript
@@filename(errors.interceptor)
import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  BadGatewayException,
  CallHandler,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

@Injectable()
export class ErrorsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    return next
      .handle()
      .pipe(
        catchError(err => throwError(() => new BadGatewayException())),
      );
  }
}
@@switch
import { Injectable, BadGatewayException } from '@nestjs/common';
import { throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

@Injectable()
export class ErrorsInterceptor {
  intercept(context, next) {
    return next
      .handle()
      .pipe(
        catchError(err => throwError(() => new BadGatewayException())),
      );
  }
}
```

#### Penimpaan stream

Terkadang Anda mungkin ingin melewati pemanggilan handler sepenuhnya dan mengembalikan nilai yang berbeda sebagai gantinya. Contoh yang umum adalah cache yang meningkatkan waktu response. Mari kita lihat **cache interceptor** sederhana yang mengembalikan response dari cache. Implementasi yang realistis juga perlu mempertimbangkan faktor-faktor seperti TTL, invalidasi cache, dan ukuran cache, yang berada di luar cakupan pembahasan ini. Contoh dasar berikut mendemonstrasikan konsep utamanya.

```typescript
@@filename(cache.interceptor)
import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable, of } from 'rxjs';

@Injectable()
export class CacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const isCached = true;
    if (isCached) {
      return of([]);
    }
    return next.handle();
  }
}
@@switch
import { Injectable } from '@nestjs/common';
import { of } from 'rxjs';

@Injectable()
export class CacheInterceptor {
  intercept(context, next) {
    const isCached = true;
    if (isCached) {
      return of([]);
    }
    return next.handle();
  }
}
```

`CacheInterceptor` kita memiliki variabel `isCached` yang di-hardcode dan response `[]` yang di-hardcode. Poin kuncinya adalah interceptor ini mengembalikan stream baru yang dibuat oleh fungsi `of()` dari RxJS, sehingga route handler **tidak akan dipanggil** sama sekali. Ketika seseorang memanggil endpoint yang menggunakan `CacheInterceptor`, response (array kosong yang di-hardcode) akan langsung dikembalikan. Untuk membangun solusi generik, gunakan `Reflector` bersama decorator kustom, seperti yang dijelaskan di bab [guards](/guards).

#### Operator lainnya

Memanipulasi stream dengan operator RxJS membuka banyak kemungkinan. Pertimbangkan kasus penggunaan umum lainnya: menangani **timeout** pada request route. Jika sebuah endpoint tidak mengembalikan apa pun dalam periode tertentu, Anda ingin menghentikan request dengan response error. Konstruksi berikut memungkinkan hal tersebut:

```typescript
@@filename(timeout.interceptor)
import { Injectable, NestInterceptor, ExecutionContext, CallHandler, RequestTimeoutException } from '@nestjs/common';
import { Observable, throwError, TimeoutError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      timeout(5000),
      catchError(err => {
        if (err instanceof TimeoutError) {
          return throwError(() => new RequestTimeoutException());
        }
        return throwError(() => err);
      }),
    );
  }
}
@@switch
import { Injectable, RequestTimeoutException } from '@nestjs/common';
import { throwError, TimeoutError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

@Injectable()
export class TimeoutInterceptor {
  intercept(context, next) {
    return next.handle().pipe(
      timeout(5000),
      catchError(err => {
        if (err instanceof TimeoutError) {
          return throwError(() => new RequestTimeoutException());
        }
        return throwError(() => err);
      }),
    );
  }
}
```

Jika route handler tidak memancarkan hasil dalam 5 detik, `timeout()` akan menggagalkan stream dengan `TimeoutError`, yang kemudian dipetakan oleh interceptor ke `RequestTimeoutException`. Melakukan unsubscribe dari stream handler tidak membatalkan pekerjaan yang sudah dimulai oleh handler (seperti query basis data yang masih berjalan), jadi tambahkan logika kustom sebelum melempar `RequestTimeoutException` jika Anda perlu melepaskan resource.
