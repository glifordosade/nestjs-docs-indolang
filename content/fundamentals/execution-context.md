### Konteks eksekusi

Nest menyediakan beberapa class utilitas yang membantu Anda menulis aplikasi yang berfungsi di berbagai konteks aplikasi (misalnya, konteks aplikasi berbasis server HTTP, microservice, dan WebSockets). Utilitas ini menyediakan informasi tentang konteks eksekusi saat ini, yang dapat Anda gunakan untuk membangun [guard](/guards), [filter](/exception-filters), dan [interceptor](/interceptors) generik yang bekerja di berbagai macam controller, method, dan konteks eksekusi.

Bab ini membahas dua class tersebut: `ArgumentsHost` dan `ExecutionContext`.

#### Class ArgumentsHost

Class `ArgumentsHost` menyediakan method untuk mengambil argumen yang diteruskan ke sebuah handler. Class ini memungkinkan Anda memilih konteks yang sesuai (misalnya, HTTP, RPC (microservice), atau WebSockets) untuk mengambil argumen. Framework ini menyediakan sebuah instance `ArgumentsHost`, yang biasanya dirujuk sebagai parameter `host`, di tempat-tempat yang mungkin Anda perlukan untuk mengaksesnya. Misalnya, method `catch()` dari sebuah [exception filter](/exception-filters#host-argumen) dipanggil dengan sebuah instance `ArgumentsHost`.

`ArgumentsHost` bertindak sebagai abstraksi atas argumen sebuah handler. Misalnya, dalam aplikasi server HTTP (saat `@nestjs/platform-express` digunakan), objek `host` membungkus array `[request, response, next]` milik Express, di mana `request` adalah objek request, `response` adalah objek response, dan `next` adalah fungsi yang mengontrol siklus request-response aplikasi. Sebaliknya, untuk aplikasi [GraphQL](/graphql/quick-start), objek `host` berisi array `[root, args, context, info]`.

#### Konteks aplikasi saat ini

Saat Anda membangun [guard](/guards), [filter](/exception-filters), dan [interceptor](/interceptors) generik yang dimaksudkan untuk berjalan di berbagai konteks aplikasi, Anda memerlukan cara untuk menentukan jenis aplikasi tempat method Anda sedang berjalan saat ini. Gunakan method `getType()` dari `ArgumentsHost` untuk hal ini. Method ini mengembalikan `'http'`, `'rpc'`, atau `'ws'` secara bawaan, dan package seperti `@nestjs/graphql` menambahkan tipenya sendiri:

```typescript
if (host.getType() === 'http') {
  // do something that is only important in the context of regular HTTP requests (REST)
} else if (host.getType() === 'rpc') {
  // do something that is only important in the context of microservice requests
} else if (host.getType<GqlContextType>() === 'graphql') {
  // do something that is only important in the context of GraphQL requests
}
```

> info **Petunjuk** Tipe `GqlContextType` diimpor dari package `@nestjs/graphql`.

Dengan tersedianya tipe aplikasi, Anda dapat menulis komponen yang lebih generik, seperti yang ditunjukkan di bawah ini.

#### Argumen handler host

Salah satu cara untuk mengambil array argumen yang diteruskan ke handler adalah method `getArgs()` milik objek host:

```typescript
const [req, res, next] = host.getArgs();
```

Anda dapat mengambil argumen tertentu berdasarkan indeks menggunakan method `getArgByIndex()`:

```typescript
const request = host.getArgByIndex(0);
const response = host.getArgByIndex(1);
```

Contoh-contoh ini mengambil objek request dan response berdasarkan indeks, yang biasanya tidak disarankan karena mengikat aplikasi ke konteks eksekusi tertentu. Sebagai gantinya, Anda dapat membuat kode Anda lebih tangguh dan dapat digunakan kembali dengan menggunakan salah satu method utilitas objek `host` untuk beralih ke konteks aplikasi yang sesuai. Method utilitas peralihan konteks ditunjukkan di bawah ini.

```typescript
/**
 * Switch context to RPC.
 */
switchToRpc(): RpcArgumentsHost;
/**
 * Switch context to HTTP.
 */
switchToHttp(): HttpArgumentsHost;
/**
 * Switch context to WebSockets.
 */
switchToWs(): WsArgumentsHost;
```

Mari kita tulis ulang contoh sebelumnya menggunakan method `switchToHttp()`. Pemanggilan helper `host.switchToHttp()` mengembalikan objek `HttpArgumentsHost` yang sesuai untuk konteks aplikasi HTTP. Objek `HttpArgumentsHost` memiliki dua method yang berguna untuk mengekstrak objek yang diinginkan. Contoh ini juga meneruskan tipe Express sebagai argumen tipe, sehingga method tersebut mengembalikan objek Express bertipe asli:

```typescript
const ctx = host.switchToHttp();
const request = ctx.getRequest<Request>();
const response = ctx.getResponse<Response>();
```

Demikian pula, `WsArgumentsHost` dan `RpcArgumentsHost` memiliki method yang mengembalikan objek yang sesuai dalam konteks WebSockets dan microservice. Berikut adalah method-method dari `WsArgumentsHost`:

```typescript
export interface WsArgumentsHost {
  /**
   * Returns the data object.
   */
  getData<T>(): T;
  /**
   * Returns the client object.
   */
  getClient<T>(): T;
}
```

Dan berikut adalah method-method dari `RpcArgumentsHost`:

```typescript
export interface RpcArgumentsHost {
  /**
   * Returns the data object.
   */
  getData<T>(): T;

  /**
   * Returns the context object.
   */
  getContext<T>(): T;
}
```

#### Class ExecutionContext

`ExecutionContext` memperluas `ArgumentsHost`, memberikan detail tambahan tentang proses eksekusi saat ini. Seperti `ArgumentsHost`, Nest menyediakan instance `ExecutionContext` di tempat-tempat yang mungkin Anda perlukan, seperti method `canActivate()` pada sebuah [guard](/guards#konteks-eksekusi) dan method `intercept()` pada sebuah [interceptor](/interceptors#execution-context). Class ini menyediakan method berikut:

```typescript
export interface ExecutionContext extends ArgumentsHost {
  /**
   * Returns the type of the controller class which the current handler belongs to.
   */
  getClass<T>(): Type<T>;
  /**
   * Returns a reference to the handler (method) that will be invoked next in the
   * request pipeline.
   */
  getHandler(): Function;
}
```

Method `getHandler()` mengembalikan referensi ke handler yang akan dipanggil. Method `getClass()` mengembalikan tipe class controller yang memiliki handler ini. Misalnya, dalam konteks HTTP, jika request yang sedang diproses adalah request `POST` yang terikat pada method `create()` di `CatsController`, `getHandler()` mengembalikan referensi ke method `create()`, dan `getClass()` mengembalikan **class** `CatsController` (bukan sebuah instance).

```typescript
const methodKey = ctx.getHandler().name; // "create"
const className = ctx.getClass().name; // "CatsController"
```

Akses ke class saat ini maupun method handler memberikan fleksibilitas yang besar. Yang paling penting, hal ini memungkinkan Anda membaca, dari dalam guard atau interceptor, metadata yang ditetapkan oleh decorator yang dibuat dengan `Reflector#createDecorator` atau oleh decorator bawaan `@SetMetadata()`. Bagian berikut membahas kasus penggunaan ini.

<app-banner-enterprise></app-banner-enterprise>

#### Reflection dan metadata

Nest memungkinkan Anda melampirkan **metadata kustom** ke route handler melalui decorator yang dibuat dengan method `Reflector#createDecorator`, atau dengan decorator bawaan `@SetMetadata()`. Bagian ini membandingkan kedua pendekatan tersebut dan menunjukkan cara mengakses metadata dari dalam guard atau interceptor.

Untuk membuat decorator bertipe kuat dengan `Reflector#createDecorator`, tentukan argumen tipenya. Misalnya, mari kita buat decorator `Roles` yang menerima array string sebagai argumen.

```ts
@@filename(roles.decorator)
import { Reflector } from '@nestjs/core';

export const Roles = Reflector.createDecorator<string[]>();
```

Decorator `Roles` di sini adalah sebuah fungsi yang menerima satu argumen bertipe `string[]`.

Untuk menggunakan decorator ini, anotasi handler dengannya:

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

Ini melampirkan metadata decorator `Roles` ke method `create()`, yang menunjukkan bahwa hanya pengguna dengan peran `admin` yang diizinkan mengakses route ini.

Untuk mengakses peran (metadata kustom) route tersebut, gunakan kembali class helper `Reflector`. `Reflector` dapat diinjeksi ke dalam sebuah class dengan cara biasa:

```typescript
@@filename(roles.guard)
@Injectable()
export class RolesGuard {
  constructor(private reflector: Reflector) {}
}
@@switch
@Injectable()
@Dependencies(Reflector)
export class RolesGuard {
  constructor(reflector) {
    this.reflector = reflector;
  }
}
```

> info **Petunjuk** Class `Reflector` diimpor dari package `@nestjs/core`.

Sekarang, untuk membaca metadata handler, gunakan method `get()`:

```typescript
const roles = this.reflector.get(Roles, context.getHandler());
```

Method `Reflector#get` menerima dua argumen: referensi decorator dan **konteks** (target decorator) tempat metadata diambil. Dalam contoh ini, **decorator** yang ditentukan adalah `Roles` (lihat berkas `roles.decorator.ts` di atas). Konteksnya disediakan oleh pemanggilan `context.getHandler()`, yang mengekstrak metadata untuk route handler yang sedang diproses. Ingat, `getHandler()` memberi Anda sebuah **referensi** ke fungsi route handler.

Sebagai alternatif, Anda dapat menerapkan metadata di tingkat controller, sehingga berlaku untuk semua route dalam class controller tersebut.

```typescript
@@filename(cats.controller)
@Roles(['admin'])
@Controller('cats')
export class CatsController {}
@@switch
@Roles(['admin'])
@Controller('cats')
export class CatsController {}
```

Dalam kasus ini, untuk mengekstrak metadata controller, teruskan `context.getClass()` sebagai argumen kedua (untuk menyediakan class controller sebagai konteks ekstraksi metadata) alih-alih `context.getHandler()`:

```typescript
@@filename(roles.guard)
const roles = this.reflector.get(Roles, context.getClass());
```

Karena metadata dapat disediakan di beberapa tingkat, Anda mungkin perlu mengekstrak dan menggabungkan metadata dari beberapa konteks. Class `Reflector` menyediakan dua method utilitas untuk hal ini. Keduanya mengekstrak metadata controller **sekaligus** method, dan menggabungkannya dengan cara yang berbeda.

Pertimbangkan skenario berikut, di mana Anda telah menyediakan metadata `Roles` di kedua tingkat.

```typescript
@@filename(cats.controller)
@Roles(['user'])
@Controller('cats')
export class CatsController {
  @Post()
  @Roles(['admin'])
  async create(@Body() createCatDto: CreateCatDto) {
    this.catsService.create(createCatDto);
  }
}
@@switch
@Roles(['user'])
@Controller('cats')
export class CatsController {
  @Post()
  @Roles(['admin'])
  @Bind(Body())
  async create(createCatDto) {
    this.catsService.create(createCatDto);
  }
}
```

Jika tujuan Anda adalah menetapkan `'user'` sebagai peran default dan menimpanya secara selektif untuk method tertentu, gunakan method `getAllAndOverride()`. Method ini mengembalikan nilai pertama yang terdefinisi, memeriksa target sesuai urutan yang Anda teruskan:

```typescript
const roles = this.reflector.getAllAndOverride(Roles, [context.getHandler(), context.getClass()]);
```

Sebuah guard dengan kode ini, yang berjalan dalam konteks method `create()` dengan metadata di atas, menghasilkan `roles` yang berisi `['admin']`.

Untuk mendapatkan metadata dari kedua tingkat dan menggabungkannya (method ini menggabungkan array maupun objek), gunakan method `getAllAndMerge()`:

```typescript
const roles = this.reflector.getAllAndMerge(Roles, [context.getHandler(), context.getClass()]);
```

Ini menghasilkan `roles` yang berisi `['admin', 'user']` (nilai digabungkan sesuai urutan target).

Untuk kedua method ini, Anda meneruskan referensi decorator (atau kunci metadata) sebagai argumen pertama, dan array konteks target metadata (yakni, pemanggilan method `getHandler()` dan/atau `getClass()`) sebagai argumen kedua.

#### Pendekatan tingkat rendah

Seperti yang disebutkan sebelumnya, alih-alih menggunakan `Reflector#createDecorator`, Anda dapat menggunakan decorator bawaan `@SetMetadata()` untuk melampirkan metadata ke sebuah handler.

```typescript
@@filename(cats.controller)
@Post()
@SetMetadata('roles', ['admin'])
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
@@switch
@Post()
@SetMetadata('roles', ['admin'])
@Bind(Body())
async create(createCatDto) {
  this.catsService.create(createCatDto);
}
```

> info **Petunjuk** Decorator `@SetMetadata()` diimpor dari package `@nestjs/common`.

Konstruksi di atas melampirkan metadata `roles` (`roles` adalah kunci metadata dan `['admin']` adalah nilai terkait) ke method `create()`. Meskipun ini berfungsi, bukanlah praktik yang baik untuk menggunakan `@SetMetadata()` secara langsung di dalam route Anda. Sebagai gantinya, buat decorator Anda sendiri, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(roles.decorator)
import { SetMetadata } from '@nestjs/common';

export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
@@switch
import { SetMetadata } from '@nestjs/common';

export const Roles = (...roles) => SetMetadata('roles', roles);
```

Pendekatan ini lebih bersih dan lebih mudah dibaca, serta menyerupai pendekatan `Reflector#createDecorator`. Perbedaannya adalah dengan `@SetMetadata()` Anda memiliki kontrol lebih besar atas kunci dan nilai metadata, dan Anda dapat membuat decorator yang menerima lebih dari satu argumen.

Dengan decorator kustom `@Roles()` yang sudah siap, Anda dapat menggunakannya untuk mendekorasi method `create()`.

```typescript
@@filename(cats.controller)
@Post()
@Roles('admin')
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
@@switch
@Post()
@Roles('admin')
@Bind(Body())
async create(createCatDto) {
  this.catsService.create(createCatDto);
}
```

Untuk mengakses peran (metadata kustom) route tersebut, gunakan kembali class helper `Reflector`:

```typescript
@@filename(roles.guard)
@Injectable()
export class RolesGuard {
  constructor(private reflector: Reflector) {}
}
@@switch
@Injectable()
@Dependencies(Reflector)
export class RolesGuard {
  constructor(reflector) {
    this.reflector = reflector;
  }
}
```

> info **Petunjuk** Class `Reflector` diimpor dari package `@nestjs/core`.

Sekarang, untuk membaca metadata handler, gunakan method `get()`.

```typescript
const roles = this.reflector.get<string[]>('roles', context.getHandler());
```

Di sini, alih-alih referensi decorator, Anda meneruskan **kunci** metadata (dalam hal ini, `'roles'`) sebagai argumen pertama. Selebihnya tetap sama seperti pada contoh `Reflector#createDecorator`.
