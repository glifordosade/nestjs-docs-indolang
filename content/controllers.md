### Controller

Controller bertanggung jawab untuk menangani **request** yang masuk dan mengirimkan **response** kembali ke klien.

<figure><img class="illustrative-image" src="/assets/Controllers_1.png" /></figure>

Tujuan sebuah controller adalah menangani request tertentu untuk aplikasi. Mekanisme **routing** menentukan controller mana yang menangani setiap request. Sebuah controller sering kali memiliki beberapa route, dan setiap route dapat melakukan tindakan yang berbeda.

Untuk membuat controller dasar, Anda menggunakan class dan **decorator**. Decorator mengaitkan class dengan metadata yang diperlukan, yang digunakan Nest untuk membangun peta routing guna menghubungkan request ke controller yang sesuai.

> info **Petunjuk** Untuk membuat controller CRUD dengan [validasi](https://docs.nestjs.com/application/validation) bawaan, gunakan [generator CRUD](https://docs.nestjs.com/recipes/crud-generator#crud-generator) dari CLI: `nest g resource [name]`.

#### Routing

Contoh berikut menggunakan decorator `@Controller()`, yang **wajib** untuk mendefinisikan controller dasar, dengan awalan jalur route opsional `cats`. Awalan jalur pada decorator `@Controller()` mengelompokkan route yang terkait dan mengurangi kode yang berulang. Misalnya, untuk mengelompokkan route yang mengelola entity kucing di bawah jalur `/cats`, tentukan awalan `cats` pada decorator `@Controller()`. Dengan begitu, Anda tidak perlu mengulang bagian jalur tersebut untuk setiap route dalam berkas.

```typescript
@@filename(cats.controller)
import { Controller, Get } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Get()
  findAll(): string {
    return 'This action returns all cats';
  }
}
@@switch
import { Controller, Get } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Get()
  findAll() {
    return 'This action returns all cats';
  }
}
```

> info **Petunjuk** Untuk membuat controller menggunakan CLI, jalankan perintah `$ nest g controller [name]`.

Decorator method request HTTP `@Get()` yang ditempatkan sebelum method `findAll()` memberi tahu Nest untuk membuat handler bagi endpoint tertentu. Sebuah endpoint didefinisikan oleh method request HTTP (dalam hal ini GET) dan jalur route. Jalur route sebuah handler menggabungkan awalan (opsional) yang dideklarasikan untuk controller **dan** jalur apa pun yang ditentukan pada decorator method. Karena contoh tersebut menetapkan awalan (`cats`) dan tidak ada jalur pada decorator method, Nest memetakan request `GET /cats` ke handler ini.

Jika decorator method juga menentukan jalur, seperti `@Get('breed')`, route yang dihasilkan adalah `GET /cats/breed`.

Ketika request `GET /cats` tiba, Nest merutekannya ke method `findAll()` yang didefinisikan pengguna. Nama method bersifat bebas: Anda harus mendeklarasikan sebuah method untuk mengikat route tersebut, tetapi Nest tidak memberikan makna khusus pada namanya.

Method ini mengembalikan kode status 200 beserta response terkait, yang dalam hal ini berupa string. Untuk menjelaskan alasannya, kita perlu memperkenalkan dua opsi **berbeda** yang disediakan Nest untuk memanipulasi response:

<table>
  <tr>
    <td>Standar (direkomendasikan)</td>
    <td>
      Dengan method bawaan ini, ketika handler route mengembalikan objek atau array JavaScript, nilai tersebut <strong>secara otomatis</strong>
      diserialisasi menjadi JSON. Ketika mengembalikan tipe primitif JavaScript (misalnya, <code>string</code>, <code>number</code>, <code>boolean</code>), Nest mengirimkan nilainya tanpa mencoba melakukan serialisasi. Oleh karena itu, penanganan response menjadi sederhana: cukup kembalikan nilainya, dan Nest akan mengurus sisanya.
      <br />
      <br /> <strong>Kode status</strong> response secara default adalah 200, kecuali untuk request POST
      yang menggunakan 201. Anda dapat mengubah perilaku ini dengan menambahkan decorator <code>@HttpCode(...)</code>
      di tingkat handler (lihat <a href='controllers#status-code'>Kode status</a>).
    </td>
  </tr>
  <tr>
    <td>Khusus library</td>
    <td>
      Anda dapat menggunakan <a href="https://expressjs.com/en/api.html#res" rel="nofollow" target="_blank">objek response</a> khusus library (misalnya, Express), yang disuntikkan dengan decorator <code>@Res()</code> pada signature handler route (misalnya, <code>findAll(@Res() response)</code>). Pendekatan ini memungkinkan Anda menggunakan method penanganan response native yang diekspos oleh objek tersebut. Misalnya, dengan Express, Anda dapat menyusun response dengan kode seperti <code>response.status(200).send()</code>.
    </td>
  </tr>
</table>

> warning **Peringatan** Nest mendeteksi ketika sebuah handler menggunakan `@Res()` atau `@Next()`, yang menandakan bahwa Anda memilih opsi khusus library. Jika kedua pendekatan digunakan secara bersamaan, pendekatan standar **secara otomatis dinonaktifkan** untuk route tersebut dan tidak lagi berfungsi sebagaimana mestinya. Untuk menggabungkannya (misalnya, menyuntikkan objek response hanya untuk mengatur cookie atau header sambil menyerahkan sisanya ke framework), atur opsi `passthrough` menjadi `true` pada decorator `@Res({{ '{' }} passthrough: true {{ '}' }})`.

<app-banner-observe></app-banner-observe>

#### Objek request

Handler sering kali memerlukan akses ke detail **request** klien. Nest menyediakan akses ke [objek request](https://expressjs.com/en/api.html#req) dari platform dasar (secara default Express). Untuk mengaksesnya, tambahkan decorator `@Req()` ke signature handler, yang menginstruksikan Nest untuk menyuntikkannya.

```typescript
@@filename(cats.controller)
import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';

@Controller('cats')
export class CatsController {
  @Get()
  findAll(@Req() request: Request): string {
    return 'This action returns all cats';
  }
}
@@switch
import { Controller, Bind, Get, Req } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Get()
  @Bind(Req())
  findAll(request) {
    return 'This action returns all cats';
  }
}
```

> info **Petunjuk** Untuk memanfaatkan typing `express` (seperti pada parameter `request: Request` di atas), instal package `@types/express`.

Objek request merepresentasikan request HTTP dan memiliki property untuk query string, parameter route, header HTTP, dan body (lihat [dokumentasi Express](https://expressjs.com/en/api.html#req)). Dalam sebagian besar kasus, Anda tidak perlu mengakses property ini secara manual. Sebagai gantinya, gunakan decorator khusus seperti `@Body()` atau `@Query()` yang sudah tersedia secara bawaan. Tabel berikut mencantumkan decorator yang disediakan dan objek khusus platform yang direpresentasikannya.

<table>
  <tbody>
    <tr>
      <td><code>@Request(), @Req()</code></td>
      <td><code>req</code></td></tr>
    <tr>
      <td><code>@Response(), @Res()</code><span class="table-code-asterisk">*</span></td>
      <td><code>res</code></td>
    </tr>
    <tr>
      <td><code>@Next()</code></td>
      <td><code>next</code></td>
    </tr>
    <tr>
      <td><code>@Session()</code></td>
      <td><code>req.session</code></td>
    </tr>
    <tr>
      <td><code>@Param(key?: string)</code></td>
      <td><code>req.params</code> / <code>req.params[key]</code></td>
    </tr>
    <tr>
      <td><code>@Body(key?: string)</code></td>
      <td><code>req.body</code> / <code>req.body[key]</code></td>
    </tr>
    <tr>
      <td><code>@Query(key?: string)</code></td>
      <td><code>req.query</code> / <code>req.query[key]</code></td>
    </tr>
    <tr>
      <td><code>@Headers(name?: string)</code></td>
      <td><code>req.headers</code> / <code>req.headers[name]</code></td>
    </tr>
    <tr>
      <td><code>@Cookies(name?: string)</code></td>
      <td>cookie request / cookie bernama <code>name</code> (lihat <a routerLink="/techniques/cookies">Cookies</a>)</td>
    </tr>
    <tr>
      <td><code>@SignedCookies(name?: string)</code></td>
      <td>signed cookie terverifikasi / signed cookie bernama <code>name</code></td>
    </tr>
    <tr>
      <td><code>@Ip()</code></td>
      <td><code>req.ip</code></td>
    </tr>
    <tr>
      <td><code>@HostParam()</code></td>
      <td><code>req.hosts</code></td>
    </tr>
  </tbody>
</table>

<sup>\* </sup>Untuk kompatibilitas dengan typing di berbagai platform HTTP dasar (misalnya, Express dan Fastify), Nest menyediakan decorator `@Res()` dan `@Response()`. `@Res()` adalah alias untuk `@Response()`. Keduanya secara langsung mengekspos objek `response` native dari platform dasar. Saat menggunakannya, instal juga typing untuk library dasar tersebut (misalnya, `@types/express`) agar dapat memanfaatkannya secara penuh. Ketika Anda menyuntikkan `@Res()` atau `@Response()` di handler route, Anda menempatkan Nest ke dalam **mode khusus library** untuk handler tersebut, dan Anda menjadi bertanggung jawab untuk mengelola response. Anda kemudian harus mengirimkan response dengan memanggil method pada objek `response` (misalnya, `res.json(...)` atau `res.send(...)`); jika tidak, request akan menggantung.

`@Body()`, `@Query()`, `@Param()`, dan `@RawBody()` juga menerima objek opsi dengan property `schema` dan `pipes`. Ini memungkinkan Anda melampirkan schema yang kompatibel dengan [Standard Schema](https://standardschema.dev/), seperti yang dibuat dengan Zod, Valibot, atau ArkType, secara langsung ke parameter route.

```typescript
@Post()
create(@Body({ schema: createCatSchema }) createCatDto: CreateCatDto) {
  return this.catsService.create(createCatDto);
}

@Get(':id')
findOne(@Param('id', { schema: z.coerce.number().int().positive() }) id: number) {
  return this.catsService.findOne(id);
}
```

Secara terpisah, decorator ini hanya melampirkan schema sebagai metadata. Untuk melakukan validasi terhadapnya, daftarkan `StandardSchemaValidationPipe` bawaan atau pipe kustom yang membaca `metadata.schema`.

> info **Petunjuk** Untuk mempelajari cara membuat decorator Anda sendiri, lihat bab [Custom route decorators](/custom-decorators).

#### Sumber daya (Resources)

Sebelumnya, kita mendefinisikan endpoint untuk mengambil resource cats (route **GET**). Biasanya, kita juga menginginkan endpoint yang membuat rekaman baru. Mari kita tambahkan handler **POST**:

```typescript
@@filename(cats.controller)
import { Controller, Get, Post } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Post()
  create(): string {
    return 'This action adds a new cat';
  }

  @Get()
  findAll(): string {
    return 'This action returns all cats';
  }
}
@@switch
import { Controller, Get, Post } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Post()
  create() {
    return 'This action adds a new cat';
  }

  @Get()
  findAll() {
    return 'This action returns all cats';
  }
}
```

Nest menyediakan decorator untuk semua HTTP method standar: `@Get()`, `@Post()`, `@Put()`, `@Delete()`, `@Patch()`, `@Options()`, `@Head()`, dan `@QueryMethod()`. Yang terakhir dipetakan ke method `QUERY`; dinamai `QueryMethod` untuk menghindari benturan dengan decorator parameter `@Query()`. Selain itu, `@All()` mendefinisikan endpoint yang menangani semuanya.

#### Wildcard route

Nest juga mendukung route berbasis pola. Sebagai contoh, tanda bintang (`*`) di akhir path bertindak sebagai wildcard yang mencocokkan kombinasi karakter apa pun. Pada contoh berikut, method `findAll()` dieksekusi untuk route mana pun yang diawali dengan `abcd/`, terlepas dari jumlah karakter yang mengikutinya.

```typescript
@Get('abcd/*')
findAll() {
  return 'This route uses a wildcard';
}
```

Path route `'abcd/*'` cocok dengan `abcd/`, `abcd/123`, `abcd/abc`, dan seterusnya. Pada path berbasis string, tanda hubung (`-`) dan titik (`.`) diinterpretasikan secara literal.

Pendekatan ini berfungsi pada Express, Fastify, dan adapter Node. Namun, Express v5 membuat routing-nya lebih ketat: pada Express biasa, wildcard harus diberi nama agar route dapat berfungsi (mis., `abcd/{{ '{' }}*splat&#125;`, dengan `splat` adalah nama sembarang untuk parameter wildcard tanpa makna khusus). Karena Nest menyediakan lapisan kompatibilitas untuk Express, Anda tetap dapat menggunakan tanda bintang tanpa nama (`*`) sebagai wildcard.

Untuk tanda bintang di **tengah route**, Express mewajibkan wildcard bernama (mis., `ab{{ '{' }}*splat&#125;cd`), sedangkan Fastify tidak mendukungnya sama sekali. Adapter Node mengikuti sintaksis Express.

#### Konflik route dan urutan resolusi

Nest mendaftarkan route sesuai urutan deklarasi. Oleh karena itu, pada adapter yang sensitif terhadap urutan seperti adapter Express bawaan, route berparameter dapat secara diam-diam menutupi (shadow) route yang lebih spesifik:

```typescript
@Controller('users')
export class UsersController {
  @Get(':id')
  findOne() {}

  @Get('me') // never reached: `:id` matches "me" first
  findMe() {}
}
```

Hal ini mudah terlewat: aplikasi melakukan boot tanpa peringatan, dan masalah baru muncul saat runtime ketika sebuah request diteruskan ke handler yang salah. Pipe seperti `ParseIntPipe` tidak membantu di sini, karena routing memilih handler *sebelum* pipe mana pun dijalankan.

NestJS v12 menambahkan dua property `NestApplicationOptions` opsional (opt-in) untuk mencegah hal ini. Keduanya secara bawaan mempertahankan perilaku sebelumnya, sehingga aplikasi yang sudah ada tidak terpengaruh kecuali Anda mengaturnya.

**`routeConflictPolicy`** mengaktifkan diagnostik saat bootstrap. Untuk setiap jenis konflik, opsi ini menerima tingkat keparahan `'off'` (bawaan), `'warn'`, atau `'error'`:

```typescript
const app = await NestFactory.create(AppModule, {
  routeConflictPolicy: { duplicate: 'error', shadow: 'warn' },
});
```

<table>
  <tr>
    <td><code>duplicate</code></td>
    <td>Dua route memiliki method, path, host, dan versi yang identik.</td>
  </tr>
  <tr>
    <td><code>shadow</code></td>
    <td>Dua pola route dapat cocok dengan request yang sama (mis., <code>/users/me</code> dan <code>/users/:id</code>).</td>
  </tr>
</table>

Dengan `'error'`, semua pasangan yang bermasalah digabungkan menjadi satu `RouteConflictException` yang dilempar saat aplikasi melakukan inisialisasi (di dalam `app.init()`, atau di dalam `app.listen()` jika Anda tidak memanggil `init()` secara eksplisit). Dengan cara ini, Anda dapat melihat setiap konflik sekaligus alih-alih satu per restart.

**`routeResolutionStrategy`** mengontrol urutan pendaftaran. Mengaturnya ke `'specificity'` akan mendaftarkan route yang paling spesifik terlebih dahulu (segmen literal diprioritaskan di atas segmen berparameter, yang diprioritaskan di atas wildcard), sehingga contoh di atas berfungsi terlepas dari urutan deklarasi:

```typescript
const app = await NestFactory.create(AppModule, {
  routeResolutionStrategy: 'specificity',
});
```

Nilai bawaannya adalah `'declaration'`, yang mempertahankan perilaku sebelumnya.

> info **Petunjuk** Selain kebijakan `duplicate`, opsi-opsi ini hanya berpengaruh pada adapter di mana urutan pendaftaran memengaruhi pencocokan. `ExpressAdapter` bersifat sensitif terhadap urutan; `FastifyAdapter` dan `NodeAdapter` tidak, karena router mereka sudah mengurutkan route berdasarkan spesifisitas. Pada kedua adapter tersebut, pengurutan `'specificity'` tidak berpengaruh dan kebijakan `shadow` hanya melaporkan route yang hanya berbeda pada nama parameternya saja (seperti `/users/:id` dan `/users/:username`), sedangkan kebijakan `duplicate` dipatuhi pada ketiga adapter tersebut. Tipe `RouteConflictPolicy`, `RouteConflictPolicyLevel`, dan `RouteResolutionStrategy` diekspor dari `@nestjs/common`.

#### Kode status

Seperti yang telah disebutkan, **kode status** response bawaan adalah **200**, kecuali untuk request POST yang secara bawaan bernilai **201**. Anda dapat mengubah perilaku ini dengan decorator `@HttpCode(...)` di tingkat handler.

```typescript
@Post()
@HttpCode(204)
create() {
  return 'This action adds a new cat';
}
```

> info **Petunjuk** Impor `HttpCode` dari package `@nestjs/common`.

Sering kali, kode status tidak bersifat statis melainkan bergantung pada berbagai faktor. Dalam kasus tersebut, gunakan objek **response** khusus library (yang diinjeksi dengan `@Res()`) atau, jika terjadi kesalahan, lempar sebuah exception.

#### Header response

Untuk menetapkan header response kustom, gunakan decorator `@Header()` atau objek response khusus library (dan panggil `res.header()` secara langsung).

```typescript
@Post()
@Header('Cache-Control', 'no-store')
create() {
  return 'This action adds a new cat';
}
```

> info **Petunjuk** Impor `Header` dari package `@nestjs/common`.

#### Pengalihan

Untuk mengalihkan response ke URL tertentu, gunakan decorator `@Redirect()` atau objek response khusus library (dan panggil `res.redirect()` secara langsung).

`@Redirect()` menerima dua argumen opsional, yaitu `url` dan `statusCode`. Jika diabaikan, `statusCode` secara bawaan bernilai `302` (`Found`).

```typescript
@Get()
@Redirect('https://nestjs.com', 301)
```

> info **Petunjuk** Untuk menentukan kode status HTTP atau URL pengalihan secara dinamis, kembalikan objek yang mengikuti interface `HttpRedirectResponse` (diekspor dari `@nestjs/common`).

Nilai yang dikembalikan akan menimpa argumen apa pun yang diteruskan ke decorator `@Redirect()`. Sebagai contoh:

```typescript
@@filename()
@Get('docs')
@Redirect('https://docs.nestjs.com', 302)
getDocs(@Query('version') version) {
  if (version && version === '5') {
    return { url: 'https://docs.nestjs.com/v5/' };
  }
}
@@switch
@Get('docs')
@Redirect('https://docs.nestjs.com', 302)
@Bind(Query('version'))
getDocs(version) {
  if (version && version === '5') {
    return { url: 'https://docs.nestjs.com/v5/' };
  }
}
```

#### Parameter route

Route dengan path statis tidak berfungsi saat Anda perlu menerima **data dinamis** sebagai bagian dari request (mis., `GET /cats/1` untuk mendapatkan cat dengan id `1`). Untuk mendefinisikan route dengan parameter, tambahkan **token** parameter route ke path route untuk menangkap nilai dinamis dari URL, seperti yang ditunjukkan oleh decorator `@Get()` pada contoh di bawah ini. Anda kemudian dapat mengakses parameter route ini dengan decorator `@Param()` yang ditambahkan ke tanda tangan method.

> info **Petunjuk** Deklarasikan route dengan parameter setelah path statis mana pun, agar path berparameter tidak mencegat lalu lintas yang ditujukan untuk path statis. Lihat [Konflik route dan urutan resolusi](/controllers#konflik-route-dan-urutan-resolusi) untuk opsi yang mendeteksi hal ini saat bootstrap atau menyelesaikannya untuk Anda.

```typescript
@@filename()
@Get(':id')
findOne(@Param() params: any): string {
  console.log(params.id);
  return `This action returns a #${params.id} cat`;
}
@@switch
@Get(':id')
@Bind(Param())
findOne(params) {
  console.log(params.id);
  return `This action returns a #${params.id} cat`;
}
```

Decorator `@Param()` mendekorasi parameter method (`params` pada contoh di atas), sehingga parameter **route** tersedia sebagai property dari parameter tersebut di dalam method. Seperti yang ditunjukkan kode, Anda mengakses parameter `id` sebagai `params.id`. Sebagai alternatif, teruskan token parameter tertentu ke decorator dan rujuk parameter route secara langsung berdasarkan namanya di dalam badan method.

> info **Petunjuk** Impor `Param` dari package `@nestjs/common`.

```typescript
@@filename()
@Get(':id')
findOne(@Param('id') id: string): string {
  return `This action returns a #${id} cat`;
}
@@switch
@Get(':id')
@Bind(Param('id'))
findOne(id) {
  return `This action returns a #${id} cat`;
}
```

#### Routing sub-domain

Decorator `@Controller()` dapat menerima opsi `host` untuk mewajibkan agar HTTP host dari request masuk cocok dengan nilai tertentu.

```typescript
@@filename(admin.controller)
@Controller({ host: 'admin.example.com' })
export class AdminController {
  @Get()
  index(): string {
    return 'Admin page';
  }
}
@@switch
@Controller({ host: 'admin.example.com' })
export class AdminController {
  @Get()
  index() {
    return 'Admin page';
  }
}
```

> warning **Peringatan** Karena **Fastify** tidak mendukung router bersarang, gunakan adapter Express bawaan atau adapter Node jika Anda mengandalkan routing sub-domain.

Seperti `path` pada route, opsi `host` dapat menggunakan token untuk menangkap nilai dinamis pada posisi tersebut di nama host, seperti yang ditunjukkan oleh token parameter host pada decorator `@Controller()` di bawah ini. Anda dapat mengakses parameter host yang dideklarasikan dengan cara ini menggunakan decorator `@HostParam()`, yang ditambahkan ke tanda tangan method.

```typescript
@@filename(account.controller)
@Controller({ host: ':account.example.com' })
export class AccountController {
  @Get()
  getInfo(@HostParam('account') account: string) {
    return account;
  }
}
@@switch
@Controller({ host: ':account.example.com' })
export class AccountController {
  @Get()
  @Bind(HostParam('account'))
  getInfo(account) {
    return account;
  }
}
```

#### Berbagi state

Pengembang yang berasal dari bahasa pemrograman lain mungkin terkejut mengetahui bahwa di Nest, hampir semuanya dibagikan di seluruh request yang masuk. Ini mencakup sumber daya seperti pool koneksi basis data, layanan singleton dengan state global, dan lainnya. Node.js tidak mengikuti model request/response multi-threaded stateless, di mana setiap request ditangani oleh thread terpisah. Oleh karena itu, penggunaan instance singleton di Nest sepenuhnya **aman**.

Meski demikian, beberapa kasus khusus mungkin memerlukan masa hidup berbasis request untuk controller, seperti caching per-request pada aplikasi GraphQL, pelacakan request, atau multi-tenancy. Untuk mempelajari cara mengontrol hal ini, lihat [Injection scopes](/fundamentals/injection-scopes).

#### Asinkronitas

JavaScript modern sangat bergantung pada penanganan data **asinkron**, dan Nest sepenuhnya mendukung fungsi `async`. Fungsi `async` selalu mengembalikan `Promise`, sehingga handler route dapat mengembalikan nilai tertunda yang diselesaikan secara otomatis oleh Nest:

```typescript
@@filename(cats.controller)
@Get()
async findAll(): Promise<any[]> {
  return [];
}
@@switch
@Get()
async findAll() {
  return [];
}
```

Handler route juga dapat mengembalikan [observable streams](https://rxjs.dev/guide/observable) RxJS. Nest berlangganan ke stream tersebut secara internal dan menyelesaikan nilai terakhir yang dipancarkan begitu stream selesai.

```typescript
@@filename(cats.controller)
@Get()
findAll(): Observable<any[]> {
  return of([]);
}
@@switch
@Get()
findAll() {
  return of([]);
}
```

Kedua pendekatan tersebut valid; pilih salah satu yang paling sesuai dengan kebutuhan Anda.

#### Payload request

Handler route POST pada contoh sebelumnya tidak menerima parameter klien apa pun. Mari kita perbaiki dengan menambahkan decorator `@Body()`.

Sebelum melanjutkan (jika Anda menggunakan TypeScript), kita perlu mendefinisikan schema **DTO** (Data Transfer Object). DTO adalah objek yang mendefinisikan bentuk data yang dikirim melalui jaringan. Anda dapat mendefinisikan schema DTO menggunakan interface **TypeScript** atau class biasa, tetapi **class** adalah pilihan yang disarankan. Class merupakan bagian dari standar JavaScript ES6, sehingga tetap dipertahankan sebagai entity nyata dalam JavaScript hasil kompilasi. Sebaliknya, interface TypeScript dihapus selama transpilasi, sehingga Nest tidak dapat mereferensikannya saat runtime. Hal ini penting karena fitur seperti **pipe** bergantung pada akses ke metatype variabel saat runtime, yang hanya dimungkinkan dengan class.

Buat class `CreateCatDto`:

```typescript
@@filename(create-cat.dto)
export class CreateCatDto {
  name: string;
  age: number;
  breed: string;
}
```

Class ini memiliki tiga property dasar. Kita sekarang dapat menggunakan DTO baru tersebut di dalam `CatsController`:

```typescript
@@filename(cats.controller)
@Post()
async create(@Body() createCatDto: CreateCatDto) {
  return 'This action adds a new cat';
}
@@switch
@Post()
@Bind(Body())
async create(createCatDto) {
  return 'This action adds a new cat';
}
```

> info **Petunjuk** `ValidationPipe` dapat menyaring property yang tidak seharusnya diterima oleh handler route. Anda membuat whitelist untuk property yang dapat diterima, dan property apa pun yang tidak ada di dalam whitelist akan otomatis dihapus dari objek yang dihasilkan. Pada contoh `CreateCatDto`, whitelist terdiri dari property `name`, `age`, dan `breed`. Pelajari lebih lanjut di [Stripping properties](https://docs.nestjs.com/application/validation#stripping-properties).

#### Parameter query

Untuk mengekstrak parameter query dari request yang masuk, gunakan decorator `@Query()`.

Pertimbangkan route yang menyaring daftar kucing berdasarkan parameter query seperti `age` dan `breed`. Pertama, definisikan parameter query di dalam `CatsController`:

```typescript
@@filename(cats.controller)
@Get()
async findAll(@Query('age') age: number, @Query('breed') breed: string) {
  return `This action returns all cats filtered by age: ${age} and breed: ${breed}`;
}
@@switch
@Get()
@Bind(Query('age'), Query('breed'))
async findAll(age, breed) {
  return `This action returns all cats filtered by age: ${age} and breed: ${breed}`;
}
```

Pada contoh ini, decorator `@Query()` mengekstrak nilai `age` dan `breed` dari string query. Misalnya, request ke:

```plaintext
GET /cats?age=2&breed=Persian
```

menghasilkan `age` bernilai `'2'` dan `breed` bernilai `'Persian'`. Nilai parameter query datang sebagai string, dan anotasi tipe `number` saja tidak mengonversinya. Untuk menerima angka, terapkan pipe seperti `ParseIntPipe` (lihat [Pipes](/pipes)).

Jika aplikasi Anda perlu menangani parameter query yang lebih kompleks, seperti objek bersarang atau array:

```plaintext
?filter[where][name]=John&filter[where][age]=30
?item[]=1&item[]=2
```

konfigurasikan adapter HTTP Anda (Express, Fastify, atau Node) untuk menggunakan parser query yang sesuai. Pada Express, gunakan parser `extended` yang mendukung objek query yang kaya:

```typescript
@@filename(main)
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.set('query parser', 'extended');
@@switch
const app = await NestFactory.create(AppModule);
app.set('query parser', 'extended');
```

Pada Fastify, gunakan opsi router `querystringParser`:

```typescript
@@filename(main)
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({
    routerOptions: {
      querystringParser: (str) => qs.parse(str),
    },
  }),
);
@@switch
const app = await NestFactory.create(
  AppModule,
  new FastifyAdapter({
    routerOptions: {
      querystringParser: (str) => qs.parse(str),
    },
  }),
);
```

Adapter Node menerima opsi `querystringParser` secara langsung:

```typescript
@@filename(main)
const app = await NestFactory.create<NestNodeApplication>(
  AppModule,
  new NodeAdapter({
    querystringParser: (str) => qs.parse(str),
  }),
);
@@switch
const app = await NestFactory.create(
  AppModule,
  new NodeAdapter({
    querystringParser: (str) => qs.parse(str),
  }),
);
```

> info **Petunjuk** `qs` adalah parser string query yang mendukung struktur bersarang dan array. Pasang dengan `npm install qs`.

#### Menangani error

Penanganan error (yaitu bekerja dengan exception) dibahas pada bab [Exception filters](/exception-filters).

#### Mengamati route di produksi

Sebuah controller yang berjalan sempurna di mesin Anda dapat berperilaku sangat berbeda di bawah trafik nyata. Di produksi, pertanyaannya tidak pernah "apakah route ini berfungsi?", melainkan "mengapa `GET /cats/:id` melambat dari 40 ms menjadi 900 ms setelah deploy hari Selasa, dan apakah itu terjadi pada setiap request atau hanya satu tenant yang kurang beruntung?"

Route handler adalah unit alami untuk menjawab pertanyaan tersebut, dan [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') melaporkan tepat pada unit itu. Karena SDK `@nestjs/observe` terhubung ke request lifecycle milik Nest sendiri alih-alih membungkus server HTTP, setiap pengukuran diberi label dengan pola route yang Anda deklarasikan (`GET /cats/:id`, bukan 10.000 URL yang berbeda). Dengan demikian, setiap route menjadi satu baris tunggal yang dapat Anda urutkan, tampilkan dalam grafik, dan beri peringatan:

```typescript
const app = await NestFactory.create(AppModule, {
  instrument: ObserveInstrument,
});
```

Bersama dengan mengimpor `ObserveModule.forRoot()` ke dalam root module Anda, itulah keseluruhan integrasinya. Dari sana, menemukan route yang lambat hanya berjarak tiga klik: urutkan daftar route berdasarkan p95; buka operasi tersebut untuk melihat apakah regresinya konstan atau melonjak-lonjak serta apakah dimulai dari suatu rilis; lalu buka satu eksekusi yang lambat dan baca waterfall-nya untuk melihat controller, service method, atau query mana yang menahan waktu. Waktu diatribusikan per **class dan method**, dengan waktu yang di-await dikurangkan, sehingga `CatsService.findOne()` yang menghabiskan 800 ms di kodenya sendiri dapat langsung dibedakan dari `CatsService.findOne()` yang menunggu 800 ms pada basis data.

Lihat bab [Observability](/observability/overview) untuk memulai pengaturan, dan [Dashboard](/observability/dashboard) untuk panduan lengkap dari sebuah peringatan hingga satu request.

#### Contoh resource lengkap

Contoh berikut menggunakan beberapa decorator yang tersedia untuk membuat controller dasar. Controller tersebut mengekspos beberapa method untuk mengakses dan memanipulasi data internal.

```typescript
@@filename(cats.controller)
import { Controller, Get, Query, Post, Body, Put, Param, Delete } from '@nestjs/common';
import { CreateCatDto, UpdateCatDto, ListAllEntities } from './dto.js';

@Controller('cats')
export class CatsController {
  @Post()
  create(@Body() createCatDto: CreateCatDto) {
    return 'This action adds a new cat';
  }

  @Get()
  findAll(@Query() query: ListAllEntities) {
    return `This action returns all cats (limit: ${query.limit} items)`;
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return `This action returns a #${id} cat`;
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() updateCatDto: UpdateCatDto) {
    return `This action updates a #${id} cat`;
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return `This action removes a #${id} cat`;
  }
}
@@switch
import { Controller, Get, Query, Post, Body, Put, Param, Delete, Bind } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Post()
  @Bind(Body())
  create(createCatDto) {
    return 'This action adds a new cat';
  }

  @Get()
  @Bind(Query())
  findAll(query) {
    return `This action returns all cats (limit: ${query.limit} items)`;
  }

  @Get(':id')
  @Bind(Param('id'))
  findOne(id) {
    return `This action returns a #${id} cat`;
  }

  @Put(':id')
  @Bind(Param('id'), Body())
  update(id, updateCatDto) {
    return `This action updates a #${id} cat`;
  }

  @Delete(':id')
  @Bind(Param('id'))
  remove(id) {
    return `This action removes a #${id} cat`;
  }
}
```

> info **Petunjuk** Nest CLI menyediakan generator (schematic) yang secara otomatis membuat **seluruh kode boilerplate**, sehingga Anda tidak perlu menulisnya secara manual. Pelajari lebih lanjut di resep [CRUD generator](/recipes/crud-generator).

#### Mulai menjalankan

Meskipun `CatsController` telah didefinisikan sepenuhnya, Nest belum mengetahuinya dan tidak akan membuat instance dari class tersebut.

Controller harus selalu menjadi bagian dari sebuah module, itulah sebabnya kita menyertakan array `controllers` di dalam decorator `@Module()`. Karena kita belum mendefinisikan module lain selain root `AppModule`, kita akan menggunakannya untuk mendaftarkan `CatsController`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats/cats.controller.js';

@Module({
  controllers: [CatsController],
})
export class AppModule {}
```

Dengan metadata ini terpasang pada class module melalui decorator `@Module()`, Nest dapat menentukan controller mana saja yang perlu dipasang.

#### Pendekatan khusus library

Sejauh ini, kita telah membahas cara standar Nest dalam memanipulasi response. Alternatifnya adalah menggunakan [objek response](https://expressjs.com/en/api.html#res) khusus library yang diinjeksikan dengan decorator `@Res()`. Untuk menyoroti perbedaannya, mari kita tulis ulang `CatsController` sebagai berikut:

```typescript
@@filename()
import { Controller, Get, Post, Res, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

@Controller('cats')
export class CatsController {
  @Post()
  create(@Res() res: Response) {
    res.status(HttpStatus.CREATED).send();
  }

  @Get()
  findAll(@Res() res: Response) {
    res.status(HttpStatus.OK).json([]);
  }
}
@@switch
import { Controller, Get, Post, Bind, Res, HttpStatus } from '@nestjs/common';

@Controller('cats')
export class CatsController {
  @Post()
  @Bind(Res())
  create(res) {
    res.status(HttpStatus.CREATED).send();
  }

  @Get()
  @Bind(Res())
  findAll(res) {
    res.status(HttpStatus.OK).json([]);
  }
}
```

Pendekatan ini menawarkan fleksibilitas lebih besar dengan memberikan kendali penuh atas objek response (misalnya manipulasi header dan akses ke fitur khusus library), tetapi harus digunakan dengan hati-hati. Pendekatan ini umumnya kurang jelas dan memiliki beberapa kekurangan. Kekurangan utamanya adalah kode Anda menjadi bergantung pada platform, karena library dasar yang berbeda mungkin mengekspos API yang berbeda pada objek response. Hal ini juga membuat pengujian menjadi lebih sulit, karena antara lain Anda perlu melakukan mock pada objek response.

Selain itu, pendekatan ini kehilangan kompatibilitas dengan fitur-fitur Nest yang bergantung pada penanganan response standar, seperti interceptor dan decorator `@HttpCode()` / `@Header()`. Untuk mengatasinya, aktifkan opsi `passthrough`:

```typescript
@@filename()
@Get()
findAll(@Res({ passthrough: true }) res: Response) {
  res.status(HttpStatus.OK);
  return [];
}
@@switch
@Get()
@Bind(Res({ passthrough: true }))
findAll(res) {
  res.status(HttpStatus.OK);
  return [];
}
```

Dengan cara ini, Anda dapat berinteraksi dengan objek response bawaan (misalnya untuk menetapkan cookie atau header berdasarkan kondisi tertentu) sembari menyerahkan sisanya kepada framework.
