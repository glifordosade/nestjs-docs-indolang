### Mapped types

Saat membangun fitur seperti **CRUD** (Create/Read/Update/Delete), sering kali berguna untuk membuat varian dari tipe entity dasar. Nest menyediakan beberapa fungsi utilitas yang melakukan transformasi tipe agar tugas ini lebih mudah.

#### Partial

Saat membangun tipe validasi input (yang juga disebut DTO), sering kali berguna untuk membuat variasi **create** dan **update** pada tipe yang sama. Sebagai contoh, varian **create** mungkin mewajibkan semua field, sementara varian **update** dapat membuat semua field menjadi opsional.

Nest menyediakan fungsi utilitas `PartialType()` untuk mempermudah tugas ini dan meminimalkan boilerplate.

Fungsi `PartialType()` mengembalikan sebuah tipe (class) dengan seluruh property dari tipe input diatur menjadi opsional. Sebagai contoh, misalkan Anda memiliki tipe **create** sebagai berikut:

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

Secara bawaan, semua field ini wajib diisi. Untuk membuat tipe dengan field yang sama, tetapi setiap field bersifat opsional, gunakan `PartialType()` dan teruskan referensi class (`CreateCatDto`) sebagai argumen:

```typescript
export class UpdateCatDto extends PartialType(CreateCatDto) {}
```

> info **Petunjuk** Fungsi `PartialType()` diimpor dari package `@nestjs/swagger`.

#### Pick

Fungsi `PickType()` membuat tipe (class) baru dengan memilih sekumpulan property dari tipe input. Sebagai contoh, misalkan Anda memulai dengan tipe seperti:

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

Anda dapat memilih sekumpulan property dari class ini menggunakan fungsi utilitas `PickType()`:

```typescript
export class UpdateCatAgeDto extends PickType(CreateCatDto, ['age'] as const) {}
```

> info **Petunjuk** Fungsi `PickType()` diimpor dari package `@nestjs/swagger`.

#### Omit

Fungsi `OmitType()` membuat tipe dengan memilih seluruh property dari tipe input lalu menghapus sekumpulan key tertentu. Sebagai contoh, misalkan Anda memulai dengan tipe seperti:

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

Anda dapat menghasilkan tipe turunan yang memiliki setiap property **kecuali** `name`, seperti ditunjukkan di bawah ini. Dalam konstruksi ini, argumen kedua untuk `OmitType()` berupa array dari nama-nama property.

```typescript
export class UpdateCatDto extends OmitType(CreateCatDto, ['name'] as const) {}
```

> info **Petunjuk** Fungsi `OmitType()` diimpor dari package `@nestjs/swagger`.

#### Intersection

Fungsi `IntersectionType()` menggabungkan dua atau lebih tipe menjadi satu tipe (class) baru. Sebagai contoh, misalkan Anda memulai dengan dua tipe seperti:

```typescript
import { ApiProperty } from '@nestjs/swagger';

export class CreateCatDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  breed: string;
}

export class AdditionalCatInfo {
  @ApiProperty()
  color: string;
}
```

Anda dapat menghasilkan tipe baru yang menggabungkan seluruh property dari kedua tipe tersebut:

```typescript
export class UpdateCatDto extends IntersectionType(
  CreateCatDto,
  AdditionalCatInfo,
) {}
```

> info **Petunjuk** Fungsi `IntersectionType()` diimpor dari package `@nestjs/swagger`.

#### Komposisi

Fungsi utilitas pemetaan tipe dapat disusun (composable). Sebagai contoh, kode berikut menghasilkan sebuah tipe (class) yang memiliki seluruh property dari tipe `CreateCatDto` kecuali `name`, dengan property-property tersebut diatur menjadi opsional:

```typescript
export class UpdateCatDto extends PartialType(
  OmitType(CreateCatDto, ['name'] as const),
) {}
```
