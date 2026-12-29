### Pipes

Pipe adalah sebuah class yang diberi anotasi decorator `@Injectable()` dan mengimplementasikan interface `PipeTransform`.

<figure>
  <img class="illustrative-image" src="/assets/Pipe_1.png" />
</figure>

Pipe memiliki dua kasus penggunaan umum:

- **transformasi**: mengubah data input ke bentuk yang diinginkan (misalnya, dari string ke integer)
- **validasi**: mengevaluasi data input dan, jika valid, meneruskannya tanpa perubahan; jika tidak, melemparkan exception

Dalam kedua kasus tersebut, pipe beroperasi pada argumen yang sedang diproses oleh <a href="controllers#route-parameters">route handler controller</a>. Nest menyisipkan pipe tepat sebelum sebuah method dipanggil; pipe menerima argumen yang ditujukan untuk method tersebut dan beroperasi padanya. Setiap transformasi atau validasi berlangsung pada titik tersebut, setelah itu route handler dipanggil dengan argumen yang (berpotensi) telah ditransformasi.

Nest hadir dengan sejumlah pipe bawaan yang dapat Anda gunakan langsung, dan Anda juga dapat membuat pipe Anda sendiri. Bab ini memperkenalkan pipe bawaan dan menunjukkan cara mengikatnya ke route handler. Bab ini kemudian membahas beberapa pipe kustom untuk menunjukkan cara membuatnya dari awal.

> info **Petunjuk** Pipe berjalan di dalam exceptions zone. Exception yang dilemparkan oleh pipe ditangani oleh lapisan exception (exception filter global dan [exception filter](/exception-filters) apa pun yang diterapkan pada konteks saat ini). Ketika sebuah pipe melemparkan exception, route handler tidak dieksekusi. Hal ini menjadikan pipe sebagai tempat yang direkomendasikan untuk memvalidasi data yang masuk ke aplikasi dari sumber eksternal, pada batas sistem.

#### Pipe bawaan

Nest menyediakan pipe berikut secara bawaan, semuanya diekspor dari package `@nestjs/common`:

- `ValidationPipe`
- `StandardSchemaValidationPipe`
- `ParseIntPipe`
- `ParseFloatPipe`
- `ParseBoolPipe`
- `ParseArrayPipe`
- `ParseUUIDPipe`
- `ParseEnumPipe`
- `DefaultValuePipe`
- `ParseFilePipe`
- `ParseDatePipe`

Mari kita mulai dengan `ParseIntPipe`. Ini adalah contoh kasus penggunaan **transformasi**: pipe ini memastikan bahwa parameter route handler dikonversi ke integer JavaScript, atau melemparkan exception jika konversi gagal. Nanti di bab ini, kita akan membuat implementasi kustom sederhana dari `ParseIntPipe`. Teknik di bawah ini juga berlaku untuk pipe transformasi bawaan lainnya (`ParseBoolPipe`, `ParseFloatPipe`, `ParseEnumPipe`, `ParseArrayPipe`, `ParseDatePipe`, dan `ParseUUIDPipe`), yang dirujuk secara kolektif dalam bab ini sebagai pipe `Parse*`.

#### Mengikat pipe

Untuk menggunakan pipe, ikat sebuah instance dari class pipe ke konteks yang sesuai. Dalam contoh `ParseIntPipe`, kita ingin mengaitkan pipe dengan method route handler tertentu dan memastikan pipe berjalan sebelum method tersebut dipanggil. Konstruksi berikut melakukan hal ini; kita menyebutnya sebagai mengikat pipe pada level parameter method:

```typescript
@Get(':id')
async findOne(@Param('id', ParseIntPipe) id: number) {
  return this.catsService.findOne(id);
}
```

Hal ini menjamin salah satu dari dua hasil: parameter yang diterima oleh `findOne()` adalah sebuah angka (seperti yang diharapkan oleh `this.catsService.findOne()`), atau sebuah exception dilemparkan sebelum route handler dipanggil.

Sebagai contoh, misalkan route dipanggil seperti berikut:

```bash
GET localhost:3000/abc
```

Nest melemparkan exception, yang menghasilkan response berikut:

```json
{
  "statusCode": 400,
  "message": "Validation failed (numeric string is expected)",
  "error": "Bad Request"
}
```

Exception tersebut mencegah isi method `findOne()` dieksekusi.

Pada contoh di atas, kita memberikan sebuah class (`ParseIntPipe`), bukan sebuah instance. Ini menyerahkan instansiasi kepada framework dan memungkinkan dependency injection. Seperti halnya guard dan exception filter, Anda juga dapat memberikan instance secara langsung (in-place), yang berguna ketika Anda ingin menyesuaikan perilaku pipe bawaan dengan memberikan opsi:

```typescript
@Get(':id')
async findOne(
  @Param('id', new ParseIntPipe({ errorHttpStatusCode: HttpStatus.NOT_ACCEPTABLE }))
  id: number,
) {
  return this.catsService.findOne(id);
}
```

Pipe transformasi lainnya (semua pipe **Parse\***) diikat dengan cara yang sama. Pipe tersebut bekerja dengan parameter route, parameter query string, dan nilai request body.

Sebagai contoh, dengan parameter query string:

```typescript
@Get()
async findOne(@Query('id', ParseIntPipe) id: number) {
  return this.catsService.findOne(id);
}
```

Contoh berikut menggunakan `ParseUUIDPipe` untuk memverifikasi bahwa parameter string adalah sebuah UUID:

```typescript
@@filename()
@Get(':uuid')
async findOne(@Param('uuid', new ParseUUIDPipe()) uuid: string) {
  return this.catsService.findOne(uuid);
}
@@switch
@Get(':uuid')
@Bind(Param('uuid', new ParseUUIDPipe()))
async findOne(uuid) {
  return this.catsService.findOne(uuid);
}
```

> info **Petunjuk** Secara default, `ParseUUIDPipe` menerima UUID versi apa pun (versi 1 hingga 8, Nil, dan Max UUID). Untuk mewajibkan versi tertentu, berikan opsi `version` (`'1'`, `'2'`, `'3'`, `'4'`, `'5'`, `'6'`, `'7'`, atau `'8'`). Mulai dari NestJS v12.1.2, opsi `version` juga menerima versi-versi ini sebagai angka (misalnya, `7`), dan `'all'` untuk menerima versi apa pun, sama seperti mengosongkan `version`. Tipe `UUIDVersion` menjelaskan nilai-nilai ini dan diekspor dari `@nestjs/common`.

Mengikat pipe validasi bekerja sedikit berbeda; kita membahasnya nanti di bab ini.

> info **Petunjuk** Lihat [Teknik validasi](/application/validation) untuk contoh lengkap mengenai pipe validasi.

#### Pipe kustom

Seperti yang disebutkan, Anda dapat membuat pipe sendiri. Meskipun Nest menyediakan implementasi bawaan `ParseIntPipe` dan `ValidationPipe` yang tangguh, mari buat versi sederhana dari masing-masing pipe tersebut dari awal untuk melihat bagaimana pipe kustom dibangun.

Kita mulai dengan `ValidationPipe` sederhana. Awalnya, pipe ini menerima nilai input dan mengembalikannya tanpa perubahan, berperilaku seperti fungsi identitas.

```typescript
@@filename(validation.pipe)
import { PipeTransform, Injectable, ArgumentMetadata } from '@nestjs/common';

@Injectable()
export class ValidationPipe implements PipeTransform {
  transform(value: any, metadata: ArgumentMetadata) {
    return value;
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class ValidationPipe {
  transform(value, metadata) {
    return value;
  }
}
```

> info **Petunjuk** `PipeTransform<T, R>` adalah interface generik yang harus diimplementasikan oleh setiap pipe. `T` menunjukkan tipe dari input `value`, dan `R` menunjukkan tipe nilai kembalian dari method `transform()`.

Setiap pipe harus mengimplementasikan method `transform()` untuk memenuhi kontrak interface `PipeTransform`. Method ini memiliki dua parameter:

- `value`
- `metadata`

Parameter `value` adalah argumen method yang sedang diproses (sebelum diterima oleh route handler), dan `metadata` adalah metadata argumen tersebut. Objek metadata memiliki property berikut:

```typescript
export interface ArgumentMetadata {
  type: 'body' | 'query' | 'param' | 'custom';
  metatype?: Type<unknown>;
  data?: string;
  schema?: StandardSchemaV1;
}
```

Property-property ini mendeskripsikan argumen yang sedang diproses:

<table>
  <tr>
    <td>
      <code>type</code>
    </td>
    <td>Menunjukkan apakah argumen berupa body
      (<code>@Body()</code>), query
      (<code>@Query()</code>), param
      (<code>@Param()</code>), atau parameter kustom (lihat
      <a routerLink="/custom-decorators">decorator kustom</a>).</td>
  </tr>
  <tr>
    <td>
      <code>metatype</code>
    </td>
    <td>
      Metatype dari argumen, misalnya,
      <code>String</code>. Nilainya adalah
      <code>undefined</code> jika Anda menghilangkan deklarasi tipe pada tanda tangan route handler atau menggunakan vanilla JavaScript.
    </td>
  </tr>
  <tr>
    <td>
      <code>data</code>
    </td>
    <td>String yang diteruskan ke decorator, misalnya,
      <code>@Body('string')</code>. Nilainya adalah
      <code>undefined</code> jika Anda tidak meneruskan string ke decorator, seperti pada <code>@Body()</code>.</td>
  </tr>
  <tr>
    <td>
      <code>schema</code>
    </td>
    <td>
      Schema yang kompatibel dengan Standard Schema yang dilampirkan melalui opsi parameter decorator seperti <code>@Body({{ '{' }} schema {{ '}' }})</code> atau <code>@Param('id', {{ '{' }} schema {{ '}' }})</code>. Nilainya adalah <code>undefined</code> jika tidak ada schema yang dilampirkan.
    </td>
  </tr>
</table>

> warning **Peringatan** Interface TypeScript hilang selama proses transpilasi. Jika tipe parameter method dideklarasikan sebagai interface alih-alih class, nilai `metatype` adalah `Object`.

> info **Petunjuk** `StandardSchemaValidationPipe` bawaan menggunakan field `schema` untuk memvalidasi argumen dengan library apa pun yang kompatibel dengan Standard Schema. Argumen tanpa schema diteruskan tanpa perubahan.

#### Validasi berbasis schema

> info **Petunjuk** Bagian berikut membangun pipe validasi dari awal untuk menunjukkan cara kerja pipe. Untuk validasi berbasis schema di produksi, gunakan `StandardSchemaValidationPipe` bawaan sebagai gantinya. Pipe ini bekerja dengan Zod, Valibot, ArkType, dan library lain yang kompatibel dengan [Standard Schema](https://standardschema.dev/), serta membaca schema yang Anda lampirkan melalui opsi `schema` pada parameter decorator seperti `@Body()` dan `@Param()`. Lihat [Validasi berbasis schema](/application/validation#validasi-berbasis-schema) untuk detailnya.

Mari buat pipe validasi kita menjadi lebih berguna. Perhatikan method `create()` dari `CatsController`: kita ingin memastikan bahwa objek body POST valid sebelum menjalankan method service.

```typescript
@@filename()
@Post()
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
@@switch
@Post()
async create(@Body() createCatDto) {
  this.catsService.create(createCatDto);
}
```

Parameter body `createCatDto` bertipe `CreateCatDto`:

```typescript
@@filename(create-cat.dto)
export class CreateCatDto {
  name: string;
  age: number;
  breed: string;
}
```

Setiap request ke method `create()` harus berisi body yang valid, sehingga kita perlu memvalidasi ketiga anggota dari objek `createCatDto`. Kita bisa melakukannya di dalam route handler, tetapi itu akan melanggar **single responsibility principle** (SRP).

Pendekatan lain adalah membuat **class validator** dan mendelegasikan tugas tersebut kepadanya. Kekurangannya adalah kita harus selalu ingat untuk memanggil validator di awal setiap method.

Bagaimana dengan middleware validasi? Ini bisa berhasil, tetapi tidak mungkin membuat **middleware generik** yang dapat digunakan di setiap konteks di seluruh aplikasi. Middleware tidak menyadari **execution context**, termasuk handler yang akan dipanggil dan parameter-parameternya.

Pipe dirancang khusus untuk kasus penggunaan ini, jadi kita akan menyempurnakan pipe validasi kita.

<app-banner-courses></app-banner-courses>

#### Validasi schema objek

Ada beberapa cara untuk memvalidasi objek dengan cara yang bersih dan [DRY](https://en.wikipedia.org/wiki/Don%27t_repeat_yourself). Salah satu pendekatan umum adalah validasi **berbasis schema**, yang kita gunakan di sini.

Library [Zod](https://zod.dev/) memungkinkan Anda mendefinisikan schema dengan API yang mudah dibaca. Mari bangun pipe validasi yang menggunakan schema Zod.

Mulai dengan menginstal package yang diperlukan:

```bash
$ npm install --save zod
```

Class di bawah ini menerima schema sebagai argumen konstruktor dan memanggil `schema.parse()`, yang memvalidasi argumen yang masuk terhadap schema tersebut.

Seperti yang disebutkan sebelumnya, **validation pipe** akan mengembalikan nilai atau melempar exception. Pipe ini mengembalikan nilai yang telah di-parse oleh schema, atau melempar `BadRequestException` jika validasi gagal.

Bagian selanjutnya menunjukkan cara menyediakan schema yang sesuai untuk route handler tertentu menggunakan decorator `@UsePipes()`. Hal ini membuat pipe validasi dapat digunakan kembali di berbagai konteks, sesuai dengan tujuan kita.

```typescript
@@filename()
import { PipeTransform, ArgumentMetadata, BadRequestException } from '@nestjs/common';
import { ZodType } from 'zod';

export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodType) {}

  transform(value: unknown, metadata: ArgumentMetadata) {
    try {
      const parsedValue = this.schema.parse(value);
      return parsedValue;
    } catch (error) {
      throw new BadRequestException('Validation failed');
    }
  }
}
@@switch
import { BadRequestException } from '@nestjs/common';

export class ZodValidationPipe {
  constructor(schema) {
    this.schema = schema;
  }

  transform(value, metadata) {
    try {
      const parsedValue = this.schema.parse(value);
      return parsedValue;
    } catch (error) {
      throw new BadRequestException('Validation failed');
    }
  }
}
```

#### Mengikat pipe validasi

Sebelumnya, kita telah melihat cara mengikat pipe transformasi (seperti `ParseIntPipe` dan pipe `Parse*` lainnya). Mengikat pipe validasi juga sama mudahnya.

Dalam kasus ini, kita ingin mengikat pipe pada level method. Untuk menggunakan `ZodValidationPipe` dalam contoh kita, kita perlu:

1. Membuat instance dari `ZodValidationPipe`
2. Meneruskan schema Zod khusus konteks ke konstruktor pipe
3. Mengikat pipe ke method

Berikut contoh schema Zod:

```typescript
import { z } from 'zod';

export const createCatSchema = z.object({
  name: z.string(),
  age: z.number(),
  breed: z.string(),
});

export type CreateCatDto = z.infer<typeof createCatSchema>;
```

Ikat pipe dengan decorator `@UsePipes()`:

```typescript
@@filename(cats.controller)
@Post()
@UsePipes(new ZodValidationPipe(createCatSchema))
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
@@switch
@Post()
@Bind(Body())
@UsePipes(new ZodValidationPipe(createCatSchema))
async create(createCatDto) {
  this.catsService.create(createCatDto);
}
```

> info **Petunjuk** Decorator `@UsePipes()` diimpor dari package `@nestjs/common`.

Anda juga dapat mengikat `ZodValidationPipe` ke parameter tertentu, bersama dengan pipe bawaan. Contoh berikut memvalidasi parameter route `id` dengan `ParseIntPipe` dan body request dengan `ZodValidationPipe`:

```typescript
@Put('/:id')
async update(
  @Param('id', ParseIntPipe) id: number,
  @Body(new ZodValidationPipe(createCatSchema)) body: CreateCatDto
): Promise<void> {
  this.catsService.update(id, body);
}
```

> warning **Peringatan** Library `zod` mengharuskan opsi compiler `strictNullChecks` diaktifkan di file `tsconfig.json` Anda.

#### Class validator

> warning **Peringatan** Teknik pada bagian ini memerlukan TypeScript dan tidak tersedia jika aplikasi Anda ditulis dalam vanilla JavaScript.

Bagian ini menyajikan implementasi alternatif dari teknik validasi kita.

Nest bekerja dengan baik bersama library [class-validator](https://github.com/typestack/class-validator), yang menyediakan validasi berbasis decorator. Validasi berbasis decorator berpadu baik dengan kemampuan **pipe** Nest, karena pipe memiliki akses ke `metatype` dari argumen yang diproses. Sebelum memulai, instal package yang diperlukan:

```bash
$ npm i --save class-validator class-transformer
```

Setelah terinstal, tambahkan beberapa decorator ke class `CreateCatDto`. Hal ini menunjukkan keunggulan signifikan dari teknik ini: class `CreateCatDto` tetap menjadi satu-satunya sumber kebenaran untuk objek body POST, sehingga Anda tidak memerlukan class validasi terpisah.

```typescript
@@filename(create-cat.dto)
import { IsString, IsInt } from 'class-validator';

export class CreateCatDto {
  @IsString()
  name: string;

  @IsInt()
  age: number;

  @IsString()
  breed: string;
}
```

> info **Petunjuk** Baca lebih lanjut tentang decorator class-validator di [dokumentasi class-validator](https://github.com/typestack/class-validator#usage).

Sekarang kita dapat membuat class `ValidationPipe` yang menggunakan decorator ini.

```typescript
@@filename(validation.pipe)
import { PipeTransform, Injectable, ArgumentMetadata, BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

@Injectable()
export class ValidationPipe implements PipeTransform<any> {
  async transform(value: any, { metatype }: ArgumentMetadata) {
    if (!metatype || !this.toValidate(metatype)) {
      return value;
    }
    const object = plainToInstance(metatype, value);
    const errors = await validate(object);
    if (errors.length > 0) {
      throw new BadRequestException('Validation failed');
    }
    return value;
  }

  private toValidate(metatype: Function): boolean {
    const types: Function[] = [String, Boolean, Number, Array, Object];
    return !types.includes(metatype);
  }
}
```

> info **Petunjuk** Pipe ini sengaja dibuat sederhana. Anda tidak harus membangun pipe validasi generik sendiri: Nest menyediakan `ValidationPipe` bawaan yang lebih mumpuni, yang dijelaskan di akhir bagian ini.

> warning **Perhatian** Kode di atas menggunakan library [class-transformer](https://github.com/typestack/class-transformer), yang dibuat oleh penulis yang sama dengan library **class-validator**, sehingga keduanya bekerja dengan baik bersama-sama.

Mari kita telusuri kode ini. Pertama, method `transform()` ditandai sebagai `async`. Hal ini dimungkinkan karena Nest mendukung pipe sinkron maupun **asinkron**. Kita menjadikan method ini `async` karena beberapa validasi class-validator [dapat bersifat async](https://github.com/typestack/class-validator#custom-validation-classes) (mengembalikan promise).

Selanjutnya, kita menggunakan destructuring untuk mengekstrak field `metatype` dari objek `ArgumentMetadata`. Ini adalah bentuk singkat dari menerima `ArgumentMetadata` secara utuh lalu menetapkan variabel `metatype` dalam pernyataan terpisah.

Method pembantu `toValidate()` melewati validasi ketika argumen yang sedang diproses adalah tipe native JavaScript. Tipe native tidak dapat dipasangi decorator validasi, sehingga tidak ada alasan untuk memvalidasinya.

Selanjutnya, kita menggunakan fungsi `plainToInstance()` dari class-transformer untuk mengubah objek argumen JavaScript biasa menjadi objek bertipe agar kita dapat menerapkan validasi. Hal ini diperlukan karena body POST yang masuk, ketika dideserialisasi dari request jaringan, **tidak memiliki informasi tipe apa pun** (beginilah cara kerja platform yang mendasarinya, seperti Express). Karena class-validator bergantung pada decorator validasi yang didefinisikan pada DTO sebelumnya, kita mengubah body yang masuk menjadi instance dari class yang didekorasi alih-alih memvalidasi objek biasa.

Terakhir, karena ini adalah **validation pipe**, pipe ini mengembalikan nilai tanpa perubahan atau melempar exception.

Langkah terakhir adalah mengikat `ValidationPipe`. Pipe dapat bercakupan parameter, bercakupan method, bercakupan controller, atau bercakupan global. Sebelumnya, kita mengikat pipe validasi berbasis Zod pada level method dengan `@UsePipes()`. Pada contoh di bawah ini, kita mengikat instance pipe ke decorator `@Body()` milik route handler agar pipe memvalidasi body POST.

```typescript
@@filename(cats.controller)
@Post()
async create(
  @Body(new ValidationPipe()) createCatDto: CreateCatDto,
) {
  this.catsService.create(createCatDto);
}
```

Pipe bercakupan parameter berguna ketika logika validasi hanya menyangkut satu parameter.

#### Pipe cakupan global

Karena `ValidationPipe` dirancang segenerik mungkin, pipe ini paling berguna sebagai pipe **cakupan global**, yang diterapkan ke setiap route handler di seluruh aplikasi.

```typescript
@@filename(main)
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

> warning **Perhatian** Pada aplikasi hibrida, `useGlobalPipes()` tidak menyiapkan pipe untuk microservice yang terhubung secara default (lihat [Aplikasi hibrida](/faq/hybrid-application) untuk mengubah perilaku ini). Pada aplikasi microservice standar (non-hibrida), `useGlobalPipes()` tetap memasang pipe secara global.

Pipe global yang didaftarkan di luar module mana pun (dengan `useGlobalPipes()`, seperti pada contoh di atas) tidak dapat melakukan injeksi dependensi, karena pengikatan terjadi di luar konteks module mana pun. Untuk mengatasinya, Anda dapat mendaftarkan pipe global **langsung dari module mana pun** menggunakan konstruksi berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';

@Module({
  providers: [
    {
      provide: APP_PIPE,
      useClass: ValidationPipe,
    },
  ],
})
export class AppModule {}
```

> info **Petunjuk** Saat Anda menggunakan pendekatan ini untuk melakukan dependency injection pada pipe, pipe tersebut bersifat global tanpa memandang di module mana Anda mendaftarkannya. Daftarkan di module tempat pipe (`ValidationPipe` pada contoh di atas) didefinisikan. `useClass` bukan satu-satunya cara untuk mendaftarkan custom provider; pelajari lebih lanjut di [Custom provider](/fundamentals/custom-providers).

#### ValidationPipe bawaan

Anda tidak perlu membuat pipe validasi generik sendiri: Nest menyediakan `ValidationPipe` siap pakai. `ValidationPipe` bawaan menawarkan lebih banyak opsi daripada contoh yang dibuat di bab ini, yang sengaja dibuat sederhana untuk mengilustrasikan mekanisme custom pipe. Untuk validasi berbasis schema, Nest juga menyediakan `StandardSchemaValidationPipe` bawaan. Lihat [Teknik validasi](/application/validation) untuk detail lengkap dan banyak contoh.

#### Kasus penggunaan transformasi

Validasi bukan satu-satunya kasus penggunaan untuk custom pipe. Seperti yang disebutkan di awal bab ini, sebuah pipe juga dapat **mentransformasi** data input ke format yang diinginkan. Hal ini dimungkinkan karena nilai yang dikembalikan dari method `transform()` menggantikan nilai argumen sebelumnya.

Kapan hal ini berguna? Terkadang data yang dikirim dari klien perlu diubah (misalnya, dikonversi dari string menjadi integer) sebelum route handler dapat memprosesnya. Beberapa field wajib mungkin juga tidak ada, dan Anda mungkin ingin menerapkan nilai default. **Pipe transformasi** menjalankan fungsi-fungsi tersebut dengan menyisipkan fungsi pemrosesan di antara request klien dan route handler.

Berikut adalah `ParseIntPipe` sederhana yang mengurai string menjadi integer. (Seperti yang disebutkan di atas, Nest memiliki `ParseIntPipe` bawaan yang lebih canggih; ini adalah contoh sederhana dari custom transformation pipe.)

```typescript
@@filename(parse-int.pipe)
import { PipeTransform, Injectable, ArgumentMetadata, BadRequestException } from '@nestjs/common';

@Injectable()
export class ParseIntPipe implements PipeTransform<string, number> {
  transform(value: string, metadata: ArgumentMetadata): number {
    const val = parseInt(value, 10);
    if (isNaN(val)) {
      throw new BadRequestException('Validation failed');
    }
    return val;
  }
}
@@switch
import { Injectable, BadRequestException } from '@nestjs/common';

@Injectable()
export class ParseIntPipe {
  transform(value, metadata) {
    const val = parseInt(value, 10);
    if (isNaN(val)) {
      throw new BadRequestException('Validation failed');
    }
    return val;
  }
}
```

Kita kemudian dapat mengikat pipe ini ke parameter yang dipilih:

```typescript
@@filename()
@Get(':id')
async findOne(@Param('id', new ParseIntPipe()) id) {
  return this.catsService.findOne(id);
}
@@switch
@Get(':id')
@Bind(Param('id', new ParseIntPipe()))
async findOne(id) {
  return this.catsService.findOne(id);
}
```

Transformasi lain yang berguna adalah mencari entity **pengguna yang ada** di basis data menggunakan ID yang diberikan dalam request:

```typescript
@@filename()
@Get(':id')
findOne(@Param('id', UserByIdPipe) userEntity: UserEntity) {
  return userEntity;
}
@@switch
@Get(':id')
@Bind(Param('id', UserByIdPipe))
findOne(userEntity) {
  return userEntity;
}
```

Implementasi pipe ini diserahkan kepada pembaca. Seperti semua transformation pipe lainnya, pipe ini menerima nilai input (sebuah `id`) dan mengembalikan nilai output (sebuah objek `UserEntity`). Hal ini membuat kode Anda lebih deklaratif dan [DRY](https://en.wikipedia.org/wiki/Don%27t_repeat_yourself) dengan memindahkan boilerplate keluar dari route handler ke dalam pipe yang dapat digunakan kembali.

#### Menyediakan nilai default

Secara default, pipe `Parse*` mengharapkan nilai parameter sudah terdefinisi dan akan melempar exception saat menerima `null` atau `undefined` (kecuali Anda mengatur opsi `optional`-nya menjadi `true`). Agar sebuah endpoint dapat menangani parameter query string yang tidak ada, sediakan nilai default yang diterapkan sebelum pipe `Parse*` memprosesnya. `DefaultValuePipe` berfungsi untuk tujuan ini. Buat instance `DefaultValuePipe` di dalam decorator `@Query()` sebelum pipe `Parse*` yang relevan, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename()
@Get()
async findAll(
  @Query('activeOnly', new DefaultValuePipe(false), ParseBoolPipe) activeOnly: boolean,
  @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
) {
  return this.catsService.findAll({ activeOnly, page });
}
```
