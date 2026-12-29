### Guard

Guard adalah sebuah class yang diberi anotasi dengan decorator `@Injectable()` yang mengimplementasikan interface `CanActivate`.

<figure><img class="illustrative-image" src="/assets/Guards_1.png" /></figure>

Guard memiliki **satu tanggung jawab**: menentukan apakah suatu request tertentu akan ditangani oleh route handler, berdasarkan kondisi yang ada pada runtime (seperti izin, peran, atau ACL). Hal ini sering disebut sebagai **otorisasi**. Pada aplikasi Express tradisional, otorisasi (dan kerabat dekatnya, **autentikasi**, yang biasanya bekerja sama dengannya) umumnya ditangani oleh [middleware](/middleware). Middleware cocok untuk autentikasi, karena tugas-tugas seperti memvalidasi token dan melampirkan property ke objek `request` tidak terikat pada konteks route tertentu (beserta metadatanya).

Namun, middleware pada dasarnya tidak mengetahui konteksnya (context-blind): middleware tidak tahu handler mana yang akan dieksekusi setelah memanggil `next()`. Sebaliknya, **guard** memiliki akses ke instance `ExecutionContext`, sehingga mengetahui secara pasti apa yang akan dieksekusi berikutnya. Seperti exception filter, pipe, dan interceptor, guard memungkinkan Anda menyisipkan logika pemrosesan tepat pada titik yang sesuai dalam siklus request/response, dan melakukannya secara deklaratif. Ini membantu menjaga kode Anda tetap DRY.

> info **Petunjuk** Guard dieksekusi **setelah** semua middleware, tetapi **sebelum** interceptor atau pipe apa pun.

#### Guard otorisasi

Seperti yang disebutkan, **otorisasi** adalah kasus penggunaan umum untuk guard, karena route tertentu seharusnya hanya tersedia ketika pemanggil (biasanya pengguna terautentikasi tertentu) memiliki izin yang memadai. `AuthGuard` yang akan kita buat sekarang mengasumsikan pengguna sudah terautentikasi, sehingga terdapat token yang dilampirkan pada header request. Guard ini mengekstrak dan memvalidasi token tersebut, lalu menggunakan informasi hasil ekstraksi untuk menentukan apakah request dapat dilanjutkan.

```typescript
@@filename(auth.guard)
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Observable } from 'rxjs';

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    const request = context.switchToHttp().getRequest();
    return validateRequest(request);
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class AuthGuard {
  async canActivate(context) {
    const request = context.switchToHttp().getRequest();
    return validateRequest(request);
  }
}
```

> info **Petunjuk** Untuk contoh nyata dari mekanisme autentikasi, lihat bab [autentikasi](/security/authentication). Untuk contoh otorisasi yang lebih kompleks, lihat bab [otorisasi](/security/authorization).

Logika di dalam fungsi `validateRequest()` dapat dibuat sesederhana atau sekompleks yang diperlukan. Inti dari contoh ini adalah menunjukkan bagaimana guard berperan dalam siklus request/response.

Setiap guard harus mengimplementasikan method `canActivate()`. Method ini mengembalikan nilai boolean yang menunjukkan apakah request saat ini diizinkan, baik secara sinkron maupun async (melalui `Promise` atau `Observable`). Nest menggunakan nilai kembalian tersebut untuk menentukan apa yang terjadi selanjutnya:

- jika mengembalikan `true`, request akan diproses.
- jika mengembalikan `false`, Nest akan menolak request.

<app-banner-enterprise></app-banner-enterprise>

#### Konteks eksekusi

Method `canActivate()` menerima satu argumen, yaitu instance `ExecutionContext`. `ExecutionContext` memperluas `ArgumentsHost`, yang telah kita bahas pada bab exception filter. Contoh di atas menggunakan method bantu yang sama yang didefinisikan pada `ArgumentsHost` untuk mendapatkan referensi ke objek `Request`. Lihat bagian **Arguments host** pada bab [exception filter](/exception-filters#host-argumen) untuk informasi lebih lanjut tentang topik ini.

Dengan memperluas `ArgumentsHost`, `ExecutionContext` menambahkan beberapa method bantu yang menyediakan detail tambahan tentang proses eksekusi saat ini. Detail ini membantu Anda membangun guard yang lebih generik yang bekerja di berbagai controller, method, dan konteks eksekusi. Lihat bab [konteks eksekusi](/fundamentals/execution-context) untuk mempelajari lebih lanjut tentang `ExecutionContext`.

#### Autentikasi berbasis peran

Mari kita buat guard yang lebih fungsional yang hanya mengizinkan akses bagi pengguna dengan peran tertentu. Kita akan mulai dengan templat guard dasar dan mengembangkannya di bagian berikutnya. Untuk saat ini, guard ini mengizinkan semua request untuk dilanjutkan:

```typescript
@@filename(roles.guard)
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Observable } from 'rxjs';

@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    return true;
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class RolesGuard {
  canActivate(context) {
    return true;
  }
}
```

#### Mengikat guard

Seperti pipe dan exception filter, guard dapat memiliki cakupan controller (controller-scoped), cakupan method (method-scoped), atau cakupan global (global-scoped). Di bawah ini, kita menyiapkan guard bercakupan controller menggunakan decorator `@UseGuards()`. Decorator ini menerima satu guard atau daftar guard yang dipisahkan koma, sehingga Anda dapat menerapkan serangkaian guard dengan satu deklarasi.

```typescript
@@filename()
@Controller('cats')
@UseGuards(RolesGuard)
export class CatsController {}
```

> info **Petunjuk** Decorator `@UseGuards()` diimpor dari package `@nestjs/common`.

Di atas, kita meneruskan class `RolesGuard` (alih-alih instance), menyerahkan tanggung jawab instansiasi kepada framework dan mengaktifkan dependency injection. Seperti halnya pipe dan exception filter, Anda juga dapat meneruskan instance secara langsung (in-place):

```typescript
@@filename()
@Controller('cats')
@UseGuards(new RolesGuard())
export class CatsController {}
```

Konstruksi di atas memasang guard ke setiap handler yang dideklarasikan oleh controller ini. Untuk menerapkan guard ke satu method saja, gunakan decorator `@UseGuards()` di **level method**.

Untuk menyiapkan guard global, gunakan method `useGlobalGuards()` dari instance aplikasi Nest:

```typescript
@@filename()
const app = await NestFactory.create(AppModule);
app.useGlobalGuards(new RolesGuard());
```

> warning **Perhatian** Pada aplikasi hibrid, `useGlobalGuards()` secara default tidak menyiapkan guard untuk microservice yang terhubung (lihat [Aplikasi hibrid](/faq/hybrid-application) untuk mengubah perilaku ini). Pada aplikasi microservice standar (non-hibrid), `useGlobalGuards()` akan memasang guard secara global.

Guard global berlaku untuk setiap controller dan setiap route handler di dalam aplikasi. Namun, guard global yang didaftarkan di luar module mana pun (dengan `useGlobalGuards()`, seperti pada contoh di atas) tidak dapat menyuntikkan dependensi, karena pendaftaran terjadi di luar konteks module mana pun. Untuk mengatasinya, daftarkan guard secara langsung dari module mana pun menggunakan konstruksi berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

@Module({
  providers: [
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
```

> info **Petunjuk** Saat Anda menggunakan pendekatan ini untuk melakukan dependency injection pada guard, guard tersebut bersifat global tanpa memandang module tempat Anda mendaftarkannya. Kami merekomendasikan untuk mendaftarkannya di module tempat guard (`RolesGuard` pada contoh di atas) didefinisikan. Selain itu, `useClass` bukan satu-satunya cara untuk mendaftarkan custom provider. Lihat [Custom provider](/fundamentals/custom-providers) untuk mempelajari lebih lanjut.

> info **Petunjuk** Anda dapat mendaftarkan token `APP_GUARD` beberapa kali (di module yang sama atau berbeda); setiap guard yang terdaftar akan dijalankan untuk setiap request, sesuai urutan pendaftaran. `APP_GUARD` (seperti token `APP_*` lainnya) adalah pseudo-provider yang dikonsumsi framework saat bootstrap: tidak dapat diambil kemudian dengan `app.get()` atau disuntikkan di tempat lain.

> info **Petunjuk** Guard bercakupan request (request-scoped) dan transient yang didaftarkan dengan `APP_GUARD` (serta enhancer lain yang didaftarkan dengan token `APP_*`) berlaku untuk controller, gateway, dan resolver. Handler yang ditemukan oleh integrasi pada provider lain, seperti queue consumer, hanya mendapatkan yang bercakupan default (default-scoped).

#### Mengatur role per handler

`RolesGuard` kita berfungsi, tetapi belum cukup pintar: guard ini belum memanfaatkan fitur guard yang paling penting, yaitu [execution context](/fundamentals/execution-context). Guard ini tidak mengetahui tentang role, atau role mana yang diizinkan untuk setiap handler. `CatsController`, misalnya, dapat memiliki skema izin yang berbeda untuk route yang berbeda. Beberapa route mungkin hanya tersedia untuk pengguna admin, sementara yang lain terbuka untuk semua orang. Bagaimana cara mencocokkan role dengan route secara fleksibel dan dapat digunakan kembali?

Di sinilah **metadata kustom** berperan (lihat [Reflection dan metadata](/fundamentals/execution-context#reflection-dan-metadata)). Nest memungkinkan Anda melampirkan **metadata** kustom ke route handler, baik melalui decorator yang dibuat dengan method statis `Reflector.createDecorator()` maupun melalui decorator bawaan `@SetMetadata()`.

Sebagai contoh, mari kita buat decorator `@Roles()` dengan method `Reflector.createDecorator()` yang melampirkan metadata ke handler. `Reflector` disediakan oleh framework secara bawaan dan diekspor dari package `@nestjs/core`.

```ts
@@filename(roles.decorator)
import { Reflector } from '@nestjs/core';

export const Roles = Reflector.createDecorator<string[]>();
```

Decorator `Roles` adalah fungsi yang menerima satu argumen bertipe `string[]`.

Untuk menggunakan decorator ini, beri anotasi pada handler dengannya:

```typescript
@@filename(cats.controller)
@Post()
@Roles(['admin'])
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
@@switch
@Post()
@Roles(['admin'])
@Bind(Body())
async create(createCatDto) {
  this.catsService.create(createCatDto);
}
```

Di sini kita telah melampirkan metadata decorator `Roles` ke method `create()`, yang menunjukkan bahwa hanya pengguna dengan role `admin` yang diizinkan mengakses route ini.

Sebagai alternatif, alih-alih menggunakan method `Reflector.createDecorator()`, Anda dapat menggunakan decorator bawaan `@SetMetadata()`. Lihat [pendekatan tingkat rendah](/fundamentals/execution-context#pendekatan-tingkat-rendah) untuk mempelajari lebih lanjut.

#### Menggabungkan semuanya

Sekarang mari kita gabungkan ini dengan `RolesGuard` kita. Saat ini, guard tersebut mengembalikan `true` dalam semua kasus, sehingga mengizinkan setiap request untuk dilanjutkan. Kita ingin membuat nilai kembaliannya bersifat kondisional, berdasarkan perbandingan **role yang ditetapkan pada pengguna saat ini** dengan role yang diperlukan oleh route yang sedang diproses. Untuk mengakses role route tersebut (metadata kustom), kita menggunakan class `Reflector` lagi, sebagai berikut:

```typescript
@@filename(roles.guard)
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from './roles.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.get(Roles, context.getHandler());
    if (!roles) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    return matchRoles(roles, user.roles);
  }
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from './roles.decorator.js';

@Injectable()
@Dependencies(Reflector)
export class RolesGuard {
  constructor(reflector) {
    this.reflector = reflector;
  }

  canActivate(context) {
    const roles = this.reflector.get(Roles, context.getHandler());
    if (!roles) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    return matchRoles(roles, user.roles);
  }
}
```

> info **Petunjuk** Dalam aplikasi Node.js, merupakan praktik umum untuk melampirkan pengguna yang terotorisasi ke objek `request`. Oleh karena itu, contoh di atas mengasumsikan bahwa `request.user` berisi instance pengguna dan role-nya. Di aplikasi Anda, Anda mungkin akan membuat asosiasi tersebut di dalam **authentication guard** kustom (atau middleware). Lihat bab [autentikasi](/security/authentication) untuk informasi lebih lanjut mengenai topik ini.

> warning **Peringatan** Fungsi `matchRoles()` tidak disediakan oleh Nest. Logikanya dapat sesederhana atau secanggih yang dibutuhkan aplikasi Anda; inti dari contoh ini adalah menunjukkan bagaimana guard berperan dalam siklus request/response.

Lihat bagian [Reflection dan metadata](/fundamentals/execution-context#reflection-dan-metadata) pada bab **Execution context** untuk detail lebih lanjut mengenai penggunaan `Reflector` secara sensitif terhadap konteks.

Ketika pengguna dengan hak akses yang tidak mencukupi melakukan request ke suatu endpoint, Nest secara otomatis mengembalikan response berikut:

```json
{
  "statusCode": 403,
  "message": "Forbidden resource",
  "error": "Forbidden"
}
```

Di balik layar, ketika sebuah guard mengembalikan `false`, framework melempar `ForbiddenException`. Untuk mengembalikan response error yang berbeda, lempar exception Anda sendiri sebagai gantinya. Sebagai contoh:

```typescript
throw new UnauthorizedException();
```

Setiap exception yang dilempar oleh guard ditangani oleh [lapisan exception](/exception-filters) (exception filter global dan exception filter apa pun yang diterapkan ke konteks saat ini).

> info **Petunjuk** Untuk contoh dunia nyata tentang cara mengimplementasikan otorisasi, lihat bab [otorisasi](/security/authorization).
