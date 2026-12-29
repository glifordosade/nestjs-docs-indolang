### Validasi

Validasi setiap data yang diterima aplikasi web sebelum menindaklanjutinya. Nest menyediakan beberapa pipe yang memvalidasi request masuk secara otomatis:

- `ValidationPipe` memvalidasi class yang didekorasi dengan aturan [class-validator](https://github.com/typestack/class-validator).
- `StandardSchemaValidationPipe` memvalidasi schema yang ditulis dengan [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), [ArkType](https://arktype.io/), atau library lain yang kompatibel dengan [Standard Schema](https://standardschema.dev/).
- `ParseIntPipe`, `ParseBoolPipe`, `ParseArrayPipe`, dan `ParseUUIDPipe` memvalidasi dan mengonversi nilai tunggal.

#### Ringkasan

Bab [Pipes](/pipes) menjelaskan cara kerja pipe dan cara mengikatnya ke parameter, route handler, controller, atau seluruh aplikasi. Bab ini melanjutkannya dan membahas penggunaan nyata dari kedua pipe validasi tersebut.

Kedua pipe berbeda dalam tempat aturan validasi berada:

- Dengan `ValidationPipe`, aturan berupa decorator pada **DTO class**, dan class tersebut juga menjadi tipe TypeScript parameter. Pendekatan ini terintegrasi dengan utilitas [mapped types](#mapped-types) dan plugin Swagger CLI.
- Dengan `StandardSchemaValidationPipe`, aturan berupa **objek schema**, dan tipe TypeScript parameter diinferensi dari schema. Schema disusun menggunakan method dari library-nya, tanpa melibatkan class atau metadata refleksi.

Kedua pipe dapat didaftarkan secara bersamaan. `ValidationPipe` hanya memvalidasi parameter yang bertipe class, dan `StandardSchemaValidationPipe` hanya memvalidasi parameter yang mendeklarasikan schema, sehingga Anda dapat mengadopsi schema secara bertahap pada aplikasi yang sudah ada.

#### Menggunakan ValidationPipe bawaan

Untuk mulai menggunakannya, instal terlebih dahulu dependensi yang diperlukan.

```bash
$ npm i --save class-validator class-transformer
```

> info **Petunjuk** `ValidationPipe` diekspor dari package `@nestjs/common`.

Karena pipe ini menggunakan library [`class-validator`](https://github.com/typestack/class-validator) dan [`class-transformer`](https://github.com/typestack/class-transformer), pipe ini mendukung banyak opsi. Teruskan opsi tersebut dalam objek konfigurasi ke constructor pipe. Opsi milik pipe itu sendiri adalah:

```typescript
export interface ValidationPipeOptions extends ValidatorOptions {
  transform?: boolean;
  disableErrorMessages?: boolean;
  exceptionFactory?: (errors: ValidationError[]) => any;
  errorFormat?: 'list' | 'grouped';
  maxErrorMessagesLength?: number;
}
```

Selain itu, semua opsi `class-validator` (yang diwarisi dari interface `ValidatorOptions`) juga tersedia:

<table>
  <tr>
    <th>Opsi</th>
    <th>Tipe</th>
    <th>Deskripsi</th>
  </tr>
  <tr>
    <td><code>enableDebugMessages</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validator akan mencetak pesan peringatan tambahan ke konsol ketika ada sesuatu yang tidak beres.</td>
  </tr>
  <tr>
    <td><code>skipUndefinedProperties</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validator akan melewati validasi semua property yang bernilai undefined pada objek yang divalidasi.</td>
  </tr>
  <tr>
    <td><code>skipNullProperties</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validator akan melewati validasi semua property yang bernilai null pada objek yang divalidasi.</td>
  </tr>
  <tr>
    <td><code>skipMissingProperties</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validator akan melewati validasi semua property yang bernilai null atau undefined pada objek yang divalidasi.</td>
  </tr>
  <tr>
    <td><code>whitelist</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validator akan menghapus property apa pun dari objek yang divalidasi (dikembalikan) yang tidak menggunakan decorator validasi.</td>
  </tr>
  <tr>
    <td><code>forbidNonWhitelisted</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, alih-alih menghapus property yang tidak ada di whitelist, validator akan melempar exception.</td>
  </tr>
  <tr>
    <td><code>forbidUnknownValues</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, upaya untuk memvalidasi objek yang tidak dikenal akan langsung gagal.</td>
  </tr>
  <tr>
    <td><code>disableErrorMessages</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, error validasi tidak akan dikembalikan ke klien.</td>
  </tr>
  <tr>
    <td><code>errorHttpStatusCode</code></td>
    <td><code>number</code></td>
    <td>Pengaturan ini memungkinkan Anda menentukan jenis exception yang akan digunakan jika terjadi error. Secara default, ini melempar <code>BadRequestException</code>.</td>
  </tr>
  <tr>
    <td><code>exceptionFactory</code></td>
    <td><code>Function</code></td>
    <td>Menerima array error validasi dan mengembalikan objek exception yang akan dilempar.</td>
  </tr>
  <tr>
    <td><code>groups</code></td>
    <td><code>string[]</code></td>
    <td>Grup yang akan digunakan selama validasi objek.</td>
  </tr>
  <tr>
    <td><code>always</code></td>
    <td><code>boolean</code></td>
    <td>Menetapkan nilai default untuk opsi <code>always</code> pada decorator. Nilai default dapat ditimpa di opsi decorator.</td>
  </tr>

  <tr>
    <td><code>strictGroups</code></td>
    <td><code>boolean</code></td>
    <td>Jika <code>groups</code> tidak diberikan atau kosong, abaikan decorator yang memiliki setidaknya satu grup.</td>
  </tr>
  <tr>
    <td><code>dismissDefaultMessages</code></td>
    <td><code>boolean</code></td>
    <td>Jika diatur ke true, validasi tidak akan menggunakan pesan bawaan. Pesan error akan selalu bernilai <code>undefined</code>        jika
      tidak diatur secara eksplisit.</td>
  </tr>
  <tr>
    <td><code>validationError.target</code></td>
    <td><code>boolean</code></td>
    <td>Menunjukkan apakah target harus diekspos dalam <code>ValidationError</code>. <code>ValidationPipe</code> mengaturnya ke <code>false</code> secara bawaan, sehingga <code>exceptionFactory</code> yang membaca <code>error.target</code> akan mendapatkan <code>undefined</code> kecuali ini diatur ke <code>true</code>.</td>
  </tr>
  <tr>
    <td><code>validationError.value</code></td>
    <td><code>boolean</code></td>
    <td>Menunjukkan apakah nilai yang divalidasi harus diekspos dalam <code>ValidationError</code>.</td>
  </tr>
  <tr>
    <td><code>stopAtFirstError</code></td>
    <td><code>boolean</code></td>
    <td>Saat diatur ke true, validasi property yang diberikan akan berhenti setelah menemukan error pertama. Nilai bawaan adalah false.</td>
  </tr>
  <tr>
    <td><code>errorFormat</code></td>
    <td><code>'list' | 'grouped'</code></td>
    <td>Menentukan format pesan error validasi. <code>'list'</code> (bawaan) mengembalikan array berisi string pesan error. <code>'grouped'</code> mengembalikan objek dengan path property sebagai key dan array berisi pesan error yang tidak dimodifikasi sebagai nilai, mempertahankan pesan validasi kustom tanpa menambahkan prefiks path induk.</td>
  </tr>
  <tr>
    <td><code>maxErrorMessagesLength</code></td>
    <td><code>number</code></td>
    <td>Panjang total maksimum, dalam karakter, dari pesan dalam response error dari exception factory bawaan. Error yang melebihi batas tersebut diabaikan, dan pesan terakhir akan menyatakannya. Atur ke <code>Infinity</code> untuk menghapus batas. Nilai yang bukan angka, seperti <code>NaN</code> yang dihasilkan <code>Number()</code> dari variabel lingkungan yang belum diatur, akan menggunakan nilai bawaan. Nilai bawaan adalah <code>1000000</code>.</td>
  </tr>
</table>

> info **Perhatian** Temukan informasi lebih lanjut mengenai package `class-validator` di [repository-nya](https://github.com/typestack/class-validator).

#### Validasi otomatis

Mulailah dengan mengikat `ValidationPipe` di tingkat aplikasi, sehingga setiap endpoint terlindungi dari menerima data yang tidak valid.

```typescript
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Untuk menguji pipe tersebut, buat sebuah endpoint dasar:

```typescript
@Post()
create(@Body() createUserDto: CreateUserDto) {
  return 'This action adds a new user';
}
```

> info **Petunjuk** TypeScript tidak menghasilkan metadata untuk **generic atau interface**, sehingga `ValidationPipe` tidak dapat memvalidasi DTO yang dideklarasikan dengannya. Gunakan class konkret untuk DTO Anda.

> info **Petunjuk** Jangan mengimpor DTO dengan impor khusus tipe (type-only import), karena impor khusus tipe dihapus pada saat runtime. Tulis `import {{ '{' }} CreateUserDto {{ '}' }}` alih-alih `import type {{ '{' }} CreateUserDto {{ '}' }}`.

Selanjutnya, tambahkan aturan validasi ke `CreateUserDto` dengan decorator yang disediakan oleh package `class-validator` (lihat [daftar lengkapnya](https://github.com/typestack/class-validator#validation-decorators)). Setiap route yang menggunakan `CreateUserDto` kemudian akan menerapkan aturan ini.

```typescript
import { IsEmail, IsNotEmpty } from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsNotEmpty()
  password: string;
}
```

Dengan aturan ini diterapkan, sebuah request yang body-nya berisi property `email` tidak valid akan menerima response `400 Bad Request` dengan body berikut:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["email must be an email"]
}
```

`ValidationPipe` juga memvalidasi bagian lain dari request. Misalnya, untuk hanya menerima nilai numerik pada parameter path `:id`, gunakan konstruksi berikut:

```typescript
@Get(':id')
findOne(@Param() params: FindOneParams) {
  return 'This action returns a user';
}
```

Seperti halnya DTO, `FindOneParams` adalah sebuah class yang mendefinisikan aturan validasi dengan `class-validator`:

```typescript
import { IsNumberString } from 'class-validator';

export class FindOneParams {
  @IsNumberString()
  id: string;
}
```

> warning **Peringatan** `@IsOptional()` melewati validator lain dari sebuah property ketika nilainya adalah `null`, bukan hanya ketika `undefined`. Body seperti `{{ '{' }}"title": null{{ '}' }}` akan lolos validasi, dan `null` dapat mencapai database Anda. Untuk property yang boleh dihilangkan tetapi tidak boleh bernilai `null`, gunakan `@ValidateIf((_, value) => value !== undefined)` sebagai pengganti `@IsOptional()`, bersama dengan validator lain dari property tersebut.

#### Menonaktifkan error mendetail

Pesan error menjelaskan apa yang salah dengan sebuah request, tetapi beberapa lingkungan produksi lebih memilih untuk tidak mengeksposnya. Untuk menonaktifkan error mendetail, teruskan objek opsi ke `ValidationPipe`:

```typescript
app.useGlobalPipes(
  new ValidationPipe({
    disableErrorMessages: true,
  }),
);
```

Hasilnya, body response tidak lagi berisi pesan error yang mendetail.

#### Menghapus property

`ValidationPipe` juga dapat memfilter property yang tidak seharusnya diterima oleh route handler. Saat Anda melakukan **whitelist** terhadap property yang dapat diterima, setiap property yang tidak termasuk dalam whitelist akan dihapus dari objek yang dihasilkan. Misalnya, jika handler mengharapkan `email` dan `password`, tetapi request juga menyertakan property `age`, maka `age` dihapus dari DTO yang dihasilkan. Untuk mengaktifkan perilaku ini, atur `whitelist` ke `true`.

```typescript
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
  }),
);
```

Dengan opsi ini diaktifkan, property tanpa decorator apa pun dalam class validasi akan dihapus.

Sebagai alternatif, Anda dapat menolak request yang berisi property di luar whitelist dengan response error. Untuk melakukannya, atur `forbidNonWhitelisted` ke `true` selain `whitelist`.

<app-banner-courses></app-banner-courses>

#### Mentransformasi objek payload

Payload datang melalui jaringan sebagai objek JavaScript biasa. `ValidationPipe` dapat mentransformasikannya menjadi instance dari class DTO-nya. Untuk mengaktifkan transformasi otomatis, atur `transform` ke `true`. Anda dapat melakukan ini di tingkat method:

```typescript
@@filename(cats.controller)
@Post()
@UsePipes(new ValidationPipe({ transform: true }))
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
```

Untuk mengaktifkan perilaku ini secara global, atur opsi tersebut pada pipe global:

```typescript
app.useGlobalPipes(
  new ValidationPipe({
    transform: true,
  }),
);
```

Dengan transformasi otomatis diaktifkan, `ValidationPipe` juga mengonversi tipe primitif. Pada contoh berikut, method `findOne()` menerima parameter path `id` sebagai argumen:

```typescript
@Get(':id')
findOne(@Param('id') id: number) {
  console.log(typeof id === 'number'); // true
  return 'This action returns a user';
}
```

Parameter path dan parameter query selalu datang sebagai string. Karena signature method mendeklarasikan `id` sebagai `number`, `ValidationPipe` mengonversi identifier string tersebut menjadi angka.

#### Konversi eksplisit

Bagian sebelumnya menunjukkan bagaimana `ValidationPipe` secara implisit mengonversi parameter query dan path berdasarkan tipe yang dideklarasikan. Konversi tersebut mengharuskan transformasi otomatis diaktifkan.

Dengan transformasi otomatis dinonaktifkan, Anda dapat mengonversi nilai secara eksplisit menggunakan `ParseIntPipe` atau `ParseBoolPipe`. Tidak ada `ParseStringPipe`, karena parameter path dan query sudah berupa string.

```typescript
@Get(':id')
findOne(
  @Param('id', ParseIntPipe) id: number,
  @Query('sort', ParseBoolPipe) sort: boolean,
) {
  console.log(typeof id === 'number'); // true
  console.log(typeof sort === 'boolean'); // true
  return 'This action returns a user';
}
```

> info **Petunjuk** `ParseIntPipe` dan `ParseBoolPipe` diekspor dari package `@nestjs/common`.

#### Mapped types

Fitur seperti **CRUD** (Create/Read/Update/Delete) sering kali memerlukan beberapa varian dari suatu tipe dasar. Nest menyediakan fungsi utilitas yang melakukan transformasi tipe tersebut.

> warning **Peringatan** Jika aplikasi Anda menggunakan package `@nestjs/swagger`, lihat [bab ini](/openapi/mapped-types) untuk informasi lebih lanjut tentang mapped types. Demikian pula, jika Anda menggunakan package `@nestjs/graphql`, lihat [bab ini](/graphql/mapped-types). Kedua package tersebut sangat bergantung pada metadata tipe, sehingga mereka mengekspor versi utilitas ini masing-masing. Mengimpornya dari `@nestjs/mapped-types` alih-alih `@nestjs/swagger` atau `@nestjs/graphql` dapat menyebabkan efek samping yang tidak terdokumentasi.

Tipe validasi input (DTO) sering hadir dalam varian **create** dan **update** dari tipe yang sama: varian **create** mewajibkan semua field, sedangkan varian **update** membuatnya bersifat opsional. Utilitas mapped types menurunkan varian tersebut tanpa mengulangi deklarasi property atau decorator validasinya. Perhatikan tipe **create** berikut:

```typescript
export class CreateCatDto {
  name: string;
  age: number;
  breed: string;
}
```

> info **Petunjuk** `PartialType()`, `PickType()`, `OmitType()`, dan `IntersectionType()` diimpor dari package `@nestjs/mapped-types`.

Fungsi `PartialType()` mengembalikan sebuah tipe (class) dengan semua property dari tipe input diatur menjadi opsional:

```typescript
export class UpdateCatDto extends PartialType(CreateCatDto) {}
```

> info **Petunjuk** Seperti `@IsOptional()`, `PartialType()` melewati validasi untuk `null` maupun `undefined`. Untuk memvalidasi `null` dan hanya melewati `undefined`, teruskan `{{ '{' }} skipNullProperties: false {{ '}' }}` sebagai argumen kedua.

Fungsi `PickType()` membangun sebuah tipe dari subset property tipe input:

```typescript
export class UpdateCatAgeDto extends PickType(CreateCatDto, ['age'] as const) {}
```

Fungsi `OmitType()` membangun sebuah tipe dengan semua property dari tipe input **kecuali** yang disebutkan. Argumen kedua adalah array yang berisi nama property:

```typescript
export class UpdateCatDto extends OmitType(CreateCatDto, ['name'] as const) {}
```

Fungsi `IntersectionType()` menggabungkan property dari dua tipe menjadi satu tipe (class) baru. Misalnya, diberikan tipe tambahan berikut:

```typescript
export class AdditionalCatInfo {
  color: string;
}
```

Tipe berikut berisi property dari keduanya:

```typescript
export class UpdateCatDto extends IntersectionType(
  CreateCatDto,
  AdditionalCatInfo,
) {}
```

Fungsi utilitas pemetaan tipe dapat dikomposisikan. Misalnya, tipe berikut memiliki semua property dari `CreateCatDto` kecuali `name`, semuanya diatur menjadi opsional:

```typescript
export class UpdateCatDto extends PartialType(
  OmitType(CreateCatDto, ['name'] as const),
) {}
```

#### Mengurai dan memvalidasi array

TypeScript tidak menghasilkan metadata untuk tipe generik seperti array, sehingga `ValidationPipe` tidak dapat memvalidasi elemen dari parameter array. Pada kode berikut, elemen-elemen `createUserDtos` tidak divalidasi:

```typescript
@Post()
createBulk(@Body() createUserDtos: CreateUserDto[]) {
  return 'This action adds new users';
}
```

Untuk memvalidasi array tersebut, buat class khusus dengan property yang membungkus array, atau gunakan `ParseArrayPipe`:

```typescript
@Post()
createBulk(
  @Body(new ParseArrayPipe({ items: CreateUserDto }))
  createUserDtos: CreateUserDto[],
) {
  return 'This action adds new users';
}
```

`ParseArrayPipe` juga berguna untuk mengurai parameter query. Pertimbangkan method `findByIds()` yang mengembalikan pengguna berdasarkan pengenal yang dikirim dalam query string:

```typescript
@Get()
findByIds(
  @Query('ids', new ParseArrayPipe({ items: Number, separator: ',' }))
  ids: number[],
) {
  return 'This action returns users by ids';
}
```

Konstruksi ini mengurai dan memvalidasi parameter query dari request seperti berikut:

```bash
GET /?ids=1,2,3
```

Secara default, `ParseArrayPipe` menolak array pada item tidak valid yang pertama. Dengan opsi `stopAtFirstError` disetel ke `false`, pipe ini memvalidasi setiap item dan melaporkan error dari semua item yang tidak valid, masing-masing diawali dengan indeks itemnya, seperti `[2] email must be an email`. Opsi `maxErrorMessagesLength`, yang diterima `ParseArrayPipe` seperti halnya `ValidationPipe`, kemudian berlaku untuk pesan dari semua item secara bersamaan: begitu batas tersebut tercapai, item tidak valid berikutnya akan mengakhiri validasi, item setelahnya tidak divalidasi, dan pesan terakhir menyatakan bahwa sebagian error dihilangkan. Dengan `exceptionFactory` kustom, batas ini tidak berlaku.

#### Validasi berbasis schema

`StandardSchemaValidationPipe` memvalidasi nilai terhadap schema alih-alih class yang diberi decorator. Pipe ini menerima schema apa pun yang mengimplementasikan spesifikasi [Standard Schema](https://standardschema.dev/), termasuk [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), dan [ArkType](https://arktype.io/). Schema menjadi satu-satunya sumber kebenaran untuk payload: schema memvalidasi nilai saat runtime, dan tipe yang disimpulkan darinya adalah tipe TypeScript dari parameter handler. Contoh-contoh di bagian ini menggunakan Zod.

```bash
$ npm i --save zod
```

Definisikan schema dan simpulkan tipe DTO darinya:

```typescript
@@filename(create-user.dto)
import { z } from 'zod';

export const createUserSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  displayName: z.string().max(50).optional(),
});

export type CreateUserDto = z.infer<typeof createUserSchema>;
```

Selanjutnya, ikat pipe pada tingkat aplikasi:

```typescript
@@filename(main)
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Kemudian sematkan schema ke parameter dengan opsi `schema` pada decorator parameter:

```typescript
@@filename(users.controller)
@Post()
create(@Body({ schema: createUserSchema }) createUserDto: CreateUserDto) {
  return this.usersService.create(createUserDto);
}
```

Pipe hanya memvalidasi parameter yang mendeklarasikan schema dan meneruskan setiap nilai lainnya tanpa perubahan, sehingga mengikatnya secara global aman dilakukan. Jika body request tidak sesuai dengan schema, aplikasi merespons dengan `400 Bad Request`. Setiap pesan diawali dengan path dari property yang tidak valid:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": [
    "email: Invalid email address",
    "password: Too small: expected string to have >=8 characters"
  ]
}
```

Opsi `schema` didukung oleh `@Body()`, `@Query()`, dan `@Param()`, serta oleh `@MessageBody()` di [gateway](/websockets/gateways) dan `@Payload()` di [microservice](/microservices/basics). Teruskan sebagai satu-satunya argumen untuk memvalidasi keseluruhan objek, atau setelah nama property untuk memvalidasi satu nilai:

```typescript
@Post('invitations')
invite(@Body('email', { schema: z.email() }) email: string) {
  return this.usersService.invite(email);
}
```

#### Koersi dan transformasi

Parameter path dan parameter query selalu datang sebagai string. Schema koersi, seperti `z.coerce.number()`, mengonversinya sebelum melakukan validasi:

```typescript
@Get(':id')
findOne(@Param('id', { schema: z.coerce.number().int().positive() }) id: number) {
  return this.usersService.findOne(id);
}
```

Schema juga dapat menerapkan nilai default dan transformasi. Schema berikut mendeskripsikan query string untuk daftar berhalaman (paginated):

```typescript
@@filename(list-users-query.dto)
import { z } from 'zod';

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
```

```typescript
@Get()
findAll(@Query({ schema: listUsersQuerySchema }) query: ListUsersQuery) {
  return this.usersService.findAll(query);
}
```

Untuk request `GET /users?page=2&search=%20kamil%20`, handler menerima `page` sebagai angka `2`, `limit` sebagai nilai default `20`, dan `search` sebagai string yang telah dipangkas `'kamil'`.

Secara default, pipe meneruskan **output** schema ke handler, sehingga koersi, nilai default, dan transformasi berlaku. Untuk memvalidasi nilai tetapi meneruskan input asli tanpa perubahan, setel `transform` ke `false`. Dalam kasus tersebut, beri tipe pada parameter dengan tipe input schema (`z.input<typeof schema>` di Zod).

#### Property yang tidak dikenal

Cara sebuah schema memperlakukan property yang tidak dideklarasikan ditentukan oleh schema itu sendiri, bukan oleh pipe. Di Zod:

- `z.object()` menghapus property yang tidak dikenal, seperti opsi `whitelist` pada `ValidationPipe`.
- `z.strictObject()` menolaknya, seperti opsi `forbidNonWhitelisted`. Pesan error-nya adalah `Unrecognized key: "age"`.
- `z.looseObject()` mempertahankannya.

#### Menurunkan schema

Utilitas [mapped types](#mapped-types) menurunkan class DTO baru dari class yang sudah ada. Dengan schema, method bawaan library menjalankan fungsi yang sama:

```typescript
@@filename(update-user.dto)
import { z } from 'zod';
import { createUserSchema } from './create-user.dto.js';

// All properties optional, like PartialType()
export const updateUserSchema = createUserSchema.partial();

// Only the listed properties, like PickType()
export const changeEmailSchema = createUserSchema.pick({ email: true });

// Every property except the listed ones, like OmitType()
export const publicProfileSchema = createUserSchema.omit({ password: true });

// Additional properties, like IntersectionType()
export const createAdminSchema = createUserSchema.extend({
  role: z.enum(['admin', 'editor']),
});

export type UpdateUserDto = z.infer<typeof updateUserSchema>;
```

Array juga tidak memerlukan penanganan khusus. Bungkus schema item dalam `z.array()`, dan setiap elemen akan divalidasi:

```typescript
@Post('bulk')
createBulk(
  @Body({ schema: z.array(createUserSchema) }) createUserDtos: CreateUserDto[],
) {
  return this.usersService.createMany(createUserDtos);
}
```

Pesan untuk elemen yang tidak valid diawali dengan indeksnya, misalnya `1.email: Invalid email address`.

#### Memvalidasi decorator kustom

Decorator parameter yang dibuat dengan [`createParamDecorator()`](/custom-decorators) juga menerima opsi `schema`. Sebagai contoh, decorator berikut mengekstrak pengenal tenant dari header request:

```typescript
@@filename(tenant-id.decorator)
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const TenantId = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest().headers['x-tenant-id'],
);
```

```typescript
@Get()
findAll(@TenantId({ schema: z.uuid() }) tenantId: string) {
  return this.projectsService.findAll(tenantId);
}
```

Pipe melewati decorator kustom kecuali Anda mengaktifkan opsi `validateCustomDecorators`:

```typescript
app.useGlobalPipes(
  new StandardSchemaValidationPipe({
    validateCustomDecorators: true,
  }),
);
```

#### Opsi validasi schema

Konstruktor `StandardSchemaValidationPipe` menerima opsi-opsi berikut:

<table>
  <tr>
    <th>Opsi</th>
    <th>Tipe</th>
    <th>Deskripsi</th>
  </tr>
  <tr>
    <td><code>transform</code></td>
    <td><code>boolean</code></td>
    <td>Jika <code>true</code>, handler menerima nilai yang dihasilkan oleh schema. Jika <code>false</code>, handler menerima input asli setelah validasi berhasil. Default: <code>true</code>.</td>
  </tr>
  <tr>
    <td><code>validateCustomDecorators</code></td>
    <td><code>boolean</code></td>
    <td>Jika <code>true</code>, parameter dari decorator kustom yang dibuat dengan <code>createParamDecorator()</code> juga ikut divalidasi. Default: <code>false</code>.</td>
  </tr>
  <tr>
    <td><code>validateOptions</code></td>
    <td><code>Record&lt;string, unknown&gt;</code></td>
    <td>Opsi yang diteruskan ke method <code>~standard.validate()</code> milik schema, untuk library yang mendukungnya.</td>
  </tr>
  <tr>
    <td><code>errorHttpStatusCode</code></td>
    <td><code>number</code></td>
    <td>Kode status HTTP dari exception yang dilempar ketika validasi gagal. Default: <code>400</code>.</td>
  </tr>
  <tr>
    <td><code>exceptionFactory</code></td>
    <td><code>Function</code></td>
    <td>Menerima array berisi masalah validasi dan mengembalikan exception yang akan dilempar.</td>
  </tr>
  <tr>
    <td><code>maxErrorMessagesLength</code></td>
    <td><code>number</code></td>
    <td>Panjang total maksimum, dalam karakter, dari pesan dalam response error dari factory exception bawaan, termasuk path yang menyertai setiap pesan. Masalah yang melampaui batas tersebut dihilangkan, dan pesan terakhir akan menyatakannya. <code>exceptionFactory</code> kustom menerima setiap masalah. Setel ke <code>Infinity</code> untuk menghapus batas. Nilai yang bukan angka, seperti <code>NaN</code> yang dihasilkan <code>Number()</code> dari variabel lingkungan yang belum disetel, akan menggunakan nilai default. Default: <code>1000000</code>.</td>
  </tr>
</table>

Gunakan `exceptionFactory` untuk mengubah bentuk response error. Setiap masalah memiliki `message` dan, untuk nilai bersarang, `path` yang segmennya berupa kunci property atau objek dengan property `key`:

```typescript
app.useGlobalPipes(
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new UnprocessableEntityException({
        message: 'Validation failed',
        errors: issues.map((issue) => ({
          path: issue.path
            ?.map((segment) => (typeof segment === 'object' ? segment.key : segment))
            .join('.'),
          message: issue.message,
        })),
      }),
  }),
);
```

Dengan factory ini, request yang tidak valid menghasilkan response `422 Unprocessable Entity`:

```json
{
  "message": "Validation failed",
  "errors": [
    { "path": "email", "message": "Invalid email address" },
    { "path": "password", "message": "Too small: expected string to have >=8 characters" }
  ]
}
```

#### Library schema lainnya

Tidak ada bagian dari pipe ini yang khusus untuk Zod. Opsi `schema` yang sama juga menerima schema Valibot:

```typescript
import * as v from 'valibot';

export const createUserSchema = v.object({
  email: v.pipe(v.string(), v.email()),
  password: v.pipe(v.string(), v.minLength(8)),
});

export type CreateUserDto = v.InferOutput<typeof createUserSchema>;
```

Atau schema ArkType:

```typescript
import { type } from 'arktype';

export const createUserSchema = type({
  email: 'string.email',
  password: 'string >= 8',
});

export type CreateUserDto = typeof createUserSchema.infer;
```

Pesan error berasal dari library tersebut, sehingga susunan kata dapat berbeda antar library.

> info **Petunjuk** Schema yang sama dapat mendeskripsikan API Anda dalam dokumen OpenAPI. Lihat [Standard Schema (Zod, Valibot)](/openapi/introduction#standard-schema-zod-valibot) pada bab OpenAPI.

Contoh yang berfungsi tersedia [di sini](https://github.com/nestjs/nest/tree/master/sample/35-zod-validation).

#### WebSockets dan Microservices

Meskipun bab ini menampilkan contoh menggunakan aplikasi HTTP (misalnya Express atau Fastify), baik `ValidationPipe` maupun `StandardSchemaValidationPipe` bekerja dengan cara yang sama untuk WebSockets dan microservice, terlepas dari transport-nya. Secara default, keduanya melempar exception HTTP ketika validasi gagal. Untuk melaporkan error dengan cara yang dipahami oleh transport, kembalikan `WsException` atau `RpcException` dari opsi `exceptionFactory`:

```typescript
new StandardSchemaValidationPipe({
  exceptionFactory: (issues) =>
    new WsException(issues.map((issue) => issue.message)),
});
```

#### Pelajari lebih lanjut

Baca lebih lanjut tentang validator kustom, pesan error, dan decorator yang tersedia di repository [class-validator](https://github.com/typestack/class-validator). Untuk library schema, lihat dokumentasi [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), dan [ArkType](https://arktype.io/), serta daftar [library yang kompatibel dengan Standard Schema](https://standardschema.dev/schema#what-schema-libraries-implement-the-spec).
