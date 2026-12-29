### Tipe dan parameter

`SwaggerModule` mencari semua decorator `@Body()`, `@Query()`, `@Param()`, dan `@Headers()` pada route handler untuk membuat dokumen API. Modul ini juga menggunakan refleksi untuk membuat definisi model yang sesuai. Perhatikan kode berikut:

```typescript
@Post()
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
```

> info **Petunjuk** Untuk menetapkan definisi body secara eksplisit, gunakan decorator `@ApiBody()` (diimpor dari package `@nestjs/swagger`).

Berdasarkan `CreateCatDto`, Swagger UI menampilkan definisi model berikut:

<figure><img src="/assets/swagger-dto.png" /></figure>

Definisi tersebut kosong, meskipun class mendeklarasikan beberapa property. Agar property class terlihat oleh `SwaggerModule`, beri anotasi menggunakan decorator `@ApiProperty()` atau gunakan [plugin CLI](/openapi/cli-plugin), yang melakukannya secara otomatis:

```typescript
import { ApiProperty } from '@nestjs/swagger';

export class CreateCatDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  age: number;

  @ApiProperty()
  breed: string;
}
```

> info **Petunjuk** Daripada memberi anotasi pada setiap property secara manual, pertimbangkan untuk menggunakan [plugin Swagger](/openapi/cli-plugin), yang menambahkan anotasi ini untuk Anda.

Buka browser dan verifikasi model `CreateCatDto` yang dihasilkan:

<figure><img src="/assets/swagger-dto2.png" /></figure>

Decorator `@ApiProperty()` juga memungkinkan Anda menetapkan berbagai property [Schema Object](https://swagger.io/specification/#schemaObject):

```typescript
@ApiProperty({
  description: 'The age of a cat',
  minimum: 1,
  default: 1,
})
age: number;
```

> info **Petunjuk** Daripada mengetik `{{"@ApiProperty({ required: false })"}}` secara eksplisit, Anda dapat menggunakan decorator ringkas `@ApiPropertyOptional()`.

Untuk menetapkan tipe property secara eksplisit, gunakan key `type`:

```typescript
@ApiProperty({
  type: Number,
})
age: number;
```

#### Array

Ketika property berupa array, Anda harus menunjukkan tipe array secara manual, seperti yang ditunjukkan di bawah ini:

```typescript
@ApiProperty({ type: [String] })
names: string[];
```

> info **Petunjuk** Pertimbangkan untuk menggunakan [plugin Swagger](/openapi/cli-plugin), yang mendeteksi array secara otomatis.

Berikan tipe tersebut sebagai elemen pertama dari sebuah array (seperti yang ditunjukkan di atas) atau tetapkan property `isArray` menjadi `true`.

<app-banner-enterprise></app-banner-enterprise>

#### Circular dependencies

Ketika Anda memiliki circular dependencies antar class, gunakan fungsi lazy untuk memberikan informasi tipe kepada `SwaggerModule`:

```typescript
@ApiProperty({ type: () => Node })
node: Node;
```

> info **Petunjuk** Pertimbangkan untuk menggunakan [plugin Swagger](/openapi/cli-plugin), yang mendeteksi circular dependencies secara otomatis.

#### Generics dan interface

TypeScript tidak menyimpan metadata tentang generics atau interface, sehingga saat Anda menggunakannya di DTO Anda, `SwaggerModule` mungkin tidak dapat membuat definisi model dengan benar saat runtime. Misalnya, module Swagger tidak dapat memeriksa kode berikut dengan benar:

```typescript
createBulk(@Body() usersDto: CreateUserDto[])
```

Untuk mengatasi batasan ini, tetapkan tipe secara eksplisit:

```typescript
@ApiBody({ type: [CreateUserDto] })
createBulk(@Body() usersDto: CreateUserDto[])
```

#### Enum

Untuk mengidentifikasi sebuah `enum`, tetapkan property `enum` pada `@ApiProperty()` ke sebuah array nilai:

```typescript
@ApiProperty({ enum: ['Admin', 'Moderator', 'User']})
role: UserRole;
```

Sebagai alternatif, definisikan enum TypeScript yang sebenarnya seperti berikut:

```typescript
export enum UserRole {
  Admin = 'Admin',
  Moderator = 'Moderator',
  User = 'User',
}
```

Anda kemudian dapat menggunakan enum tersebut secara langsung dengan decorator parameter `@Query()`, dikombinasikan dengan decorator `@ApiQuery()`:

```typescript
@ApiQuery({ name: 'role', enum: UserRole })
async filterByRole(@Query('role') role: UserRole = UserRole.User) {}
```

<figure><img src="/assets/enum_query.gif" /></figure>

Dengan `isArray` ditetapkan ke `true`, nilai-nilai `enum` dapat dipilih dalam **multi-select**:

<figure><img src="/assets/enum_query_array.gif" /></figure>

#### Schema enum

Secara default, property `enum` menambahkan definisi [enum](https://swagger.io/docs/specification/data-models/enums/) mentah ke `parameter`:

```yaml
- breed:
    type: 'string'
    enum:
      - Persian
      - Tabby
      - Siamese
```

Spesifikasi ini bekerja untuk sebagian besar kasus. Namun, jika Anda menggunakan tool yang mengambil spesifikasi sebagai **input** dan menghasilkan kode **client-side**, kode yang dihasilkan mungkin berisi `enums` yang terduplikasi. Perhatikan potongan kode berikut:

```typescript
// generated client-side code
export class CatDetail {
  breed: CatDetailEnum;
}

export class CatInformation {
  breed: CatInformationEnum;
}

export enum CatDetailEnum {
  Persian = 'Persian',
  Tabby = 'Tabby',
  Siamese = 'Siamese',
}

export enum CatInformationEnum {
  Persian = 'Persian',
  Tabby = 'Tabby',
  Siamese = 'Siamese',
}
```

> info **Petunjuk** Potongan kode di atas dihasilkan menggunakan tool bernama [NSwag](https://github.com/RicoSuter/NSwag).

Hasilnya berisi dua `enums` yang identik. Untuk mengatasi masalah ini, berikan `enumName` bersama property `enum` di decorator Anda:

```typescript
export class CatDetail {
  @ApiProperty({ enum: CatBreed, enumName: 'CatBreed' })
  breed: CatBreed;
}
```

Property `enumName` membuat `@nestjs/swagger` mengubah `CatBreed` menjadi `schema` tersendiri, sehingga enum `CatBreed` dapat digunakan kembali. Spesifikasinya terlihat seperti berikut:

```yaml
CatDetail:
  type: 'object'
  properties:
    ...
    - breed:
        schema:
          $ref: '#/components/schemas/CatBreed'
CatBreed:
  type: string
  enum:
    - Persian
    - Tabby
    - Siamese
```

> info **Petunjuk** Decorator `@ApiQuery()` dan `@ApiParam()` juga menerima `enumName` bersama `enum`.

#### Contoh nilai property

Untuk menetapkan satu contoh bagi sebuah property, gunakan key `example`:

```typescript
@ApiProperty({
  example: 'persian',
})
breed: string;
```

Untuk memberikan beberapa contoh, gunakan key `examples` dan berikan sebuah objek dengan struktur seperti ini:

```typescript
@ApiProperty({
  examples: {
    Persian: { value: 'persian' },
    Tabby: { value: 'tabby' },
    Siamese: { value: 'siamese' },
    'Scottish Fold': { value: 'scottish_fold' },
  },
})
breed: string;
```

#### Definisi mentah

Dalam kasus tertentu, seperti array bersarang dalam atau matriks, Anda mungkin perlu mendefinisikan tipe Anda secara manual:

```typescript
@ApiProperty({
  type: 'array',
  items: {
    type: 'array',
    items: {
      type: 'number',
    },
  },
})
coords: number[][];
```

Anda juga dapat menentukan schema objek mentah:

```typescript
@ApiProperty({
  type: 'object',
  properties: {
    name: {
      type: 'string',
      example: 'Error'
    },
    status: {
      type: 'number',
      example: 400
    }
  },
  required: ['name', 'status']
})
rawDefinition: Record<string, any>;
```

Untuk mendefinisikan konten input/output secara manual di class controller, gunakan property `schema`:

```typescript
@ApiBody({
  schema: {
    type: 'array',
    items: {
      type: 'array',
      items: {
        type: 'number',
      },
    },
  },
})
async create(@Body() coords: number[][]) {}
```

#### Model tambahan

Untuk mendefinisikan model tambahan yang tidak direferensikan secara langsung oleh controller Anda tetapi harus diperiksa oleh module Swagger, gunakan decorator `@ApiExtraModels()`:

```typescript
@ApiExtraModels(ExtraModel)
export class CreateCatDto {}
```

> info **Petunjuk** Anda hanya perlu menggunakan `@ApiExtraModels()` sekali untuk sebuah class model tertentu.

Sebagai alternatif, berikan objek opsi dengan property `extraModels` ke method `SwaggerModule.createDocument()`:

```typescript
const documentFactory = () =>
  SwaggerModule.createDocument(app, options, {
    extraModels: [ExtraModel],
  });
```

Untuk mendapatkan referensi (`$ref`) ke model Anda, gunakan fungsi `getSchemaPath(ExtraModel)`:

```typescript
'application/vnd.api+json': {
   schema: { $ref: getSchemaPath(ExtraModel) },
},
```

#### oneOf, anyOf, allOf

Untuk menggabungkan schema, gunakan kata kunci `oneOf`, `anyOf`, atau `allOf` (lihat [oneOf, anyOf, allOf, not](https://swagger.io/docs/specification/data-models/oneof-anyof-allof-not/) di dokumentasi Swagger):

```typescript
@ApiProperty({
  oneOf: [
    { $ref: getSchemaPath(Cat) },
    { $ref: getSchemaPath(Dog) },
  ],
})
pet: Cat | Dog;
```

Untuk mendefinisikan array polimorfik (yaitu array yang anggotanya mencakup beberapa schema), gunakan definisi mentah (lihat di atas) untuk mendefinisikan tipe Anda secara manual:

```typescript
type Pet = Cat | Dog;

@ApiProperty({
  type: 'array',
  items: {
    oneOf: [
      { $ref: getSchemaPath(Cat) },
      { $ref: getSchemaPath(Dog) },
    ],
  },
})
pets: Pet[];
```

> info **Petunjuk** Fungsi `getSchemaPath()` diimpor dari `@nestjs/swagger`.

Baik `Cat` maupun `Dog` harus didefinisikan sebagai model tambahan menggunakan decorator `@ApiExtraModels()` (pada level class).

#### Nama dan deskripsi schema

Nama schema yang dihasilkan didasarkan pada nama class model aslinya (misalnya, model `CreateCatDto` menghasilkan schema `CreateCatDto`). Untuk mengubah nama schema, gunakan decorator `@ApiSchema()`:

```typescript
@ApiSchema({ name: 'CreateCatRequest' })
class CreateCatDto {}
```

Model di atas diterjemahkan menjadi schema `CreateCatRequest`.

Secara default, schema yang dihasilkan tidak memiliki deskripsi. Untuk menambahkannya, gunakan atribut `description`:

```typescript
@ApiSchema({ description: 'Description of the CreateCatDto schema' })
class CreateCatDto {}
```

Deskripsi tersebut kemudian disertakan ke dalam schema:

```yaml
schemas:
  CreateCatDto:
    type: object
    description: Description of the CreateCatDto schema
```

`@ApiSchema()` juga menerima kata kunci yang berlaku untuk schema secara keseluruhan (di `@nestjs/swagger` 12.1.3 dan yang lebih baru): `title`, `deprecated`, `example`, `examples`, `externalDocs`, `xml`, `discriminator`, `readOnly`, `writeOnly`, `nullable`, `additionalProperties`, `patternProperties`, `minProperties`, dan `maxProperties`. Semuanya disalin apa adanya ke dalam schema yang dihasilkan. Misalnya, untuk menandai sebuah model sebagai deprecated, dan menyatakan bahwa model tersebut tidak menerima property di luar yang dideklarasikannya:

```typescript
@ApiSchema({ deprecated: true, additionalProperties: false })
class LegacyCatDto {
  @ApiProperty()
  name: string;
}
```

Schema yang dihasilkan kemudian membawa kedua kata kunci tersebut:

```yaml
schemas:
  LegacyCatDto:
    type: object
    properties:
      name:
        type: string
    deprecated: true
    additionalProperties: false
    required:
      - name
```
