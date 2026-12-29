### Mapped types

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Saat Anda membangun fitur seperti CRUD (Create/Read/Update/Delete), sering kali berguna untuk membuat varian dari tipe entity dasar. Nest menyediakan beberapa fungsi utilitas yang melakukan transformasi tipe untuk memudahkan tugas ini.

#### Partial

Saat membangun tipe validasi input (disebut juga Data Transfer Object atau DTO), sering kali berguna untuk membuat variasi **create** dan **update** pada tipe yang sama. Misalnya, varian **create** mungkin mewajibkan semua field, sementara varian **update** membuat semua field menjadi opsional.

Nest menyediakan fungsi utilitas `PartialType()` untuk mempermudah tugas ini dan meminimalkan boilerplate.

Fungsi `PartialType()` mengembalikan sebuah tipe (class) dengan semua property dari tipe input diatur menjadi opsional. Misalnya, misalkan kita memiliki tipe **create** sebagai berikut:

```typescript
@InputType()
class CreateUserInput {
  @Field()
  email: string;

  @Field()
  password: string;

  @Field()
  firstName: string;
}
```

Secara default, semua field ini bersifat wajib. Untuk membuat tipe dengan field yang sama, tetapi masing-masing bersifat opsional, gunakan `PartialType()` dengan meneruskan referensi class (`CreateUserInput`) sebagai argumen:

```typescript
@InputType()
export class UpdateUserInput extends PartialType(CreateUserInput) {}
```

> info **Petunjuk** Fungsi `PartialType()` diimpor dari package `@nestjs/graphql`.

Fungsi `PartialType()` menerima argumen kedua opsional: referensi ke factory decorator. Gunakan untuk mengubah decorator yang diterapkan pada class hasil (child). Jika Anda tidak menentukannya, class child secara efektif menggunakan decorator yang sama dengan class **parent** (class yang dirujuk pada argumen pertama). Pada contoh di atas, kita memperluas `CreateUserInput`, yang dianotasi dengan decorator `@InputType()`. Karena kita ingin `UpdateUserInput` diperlakukan seolah-olah juga didekorasi dengan `@InputType()`, kita tidak perlu meneruskan `InputType` sebagai argumen kedua. Jika tipe parent dan child berbeda (misalnya, parent didekorasi dengan `@ObjectType()`), teruskan `InputType` sebagai argumen kedua:

```typescript
@InputType()
export class UpdateUserInput extends PartialType(User, InputType) {}
```

Alih-alih factory decorator, Anda dapat meneruskan objek opsi sebagai argumen kedua. Objek ini menerima property `decorator`, `omitDefaultValues` (atur ke `true` untuk menghapus nilai default yang diwarisi dari field parent), dan `skipNullProperties` (defaultnya `true`; atur ke `false` untuk melewati validasi hanya pada nilai `undefined`, dan tetap memvalidasi `null`).

#### Pick

Fungsi `PickType()` membangun tipe (class) baru dengan memilih sekumpulan property dari tipe input. Misalnya, misalkan kita mulai dengan tipe seperti berikut:

```typescript
@InputType()
class CreateUserInput {
  @Field()
  email: string;

  @Field()
  password: string;

  @Field()
  firstName: string;
}
```

Anda dapat memilih sekumpulan property dari class ini menggunakan fungsi utilitas `PickType()`:

```typescript
@InputType()
export class UpdateEmailInput extends PickType(CreateUserInput, [
  'email',
] as const) {}
```

> info **Petunjuk** Fungsi `PickType()` diimpor dari package `@nestjs/graphql`.

#### Omit

Fungsi `OmitType()` membangun sebuah tipe dengan memilih semua property dari tipe input lalu menghapus sekumpulan key tertentu. Misalnya, misalkan kita mulai dengan tipe seperti berikut:

```typescript
@InputType()
class CreateUserInput {
  @Field()
  email: string;

  @Field()
  password: string;

  @Field()
  firstName: string;
}
```

Anda dapat menghasilkan tipe turunan yang memiliki setiap property **kecuali** `email`, seperti ditunjukkan di bawah ini. Di sini, argumen kedua untuk `OmitType()` adalah array nama property.

```typescript
@InputType()
export class UpdateUserInput extends OmitType(CreateUserInput, [
  'email',
] as const) {}
```

> info **Petunjuk** Fungsi `OmitType()` diimpor dari package `@nestjs/graphql`.

#### Intersection

Fungsi `IntersectionType()` menggabungkan dua tipe menjadi satu tipe (class) baru. Misalnya, misalkan kita mulai dengan dua tipe seperti berikut:

```typescript
@InputType()
class CreateUserInput {
  @Field()
  email: string;

  @Field()
  password: string;
}

@ObjectType()
export class AdditionalUserInfo {
  @Field()
  firstName: string;

  @Field()
  lastName: string;
}
```

Anda dapat menghasilkan tipe baru yang menggabungkan semua property dari kedua tipe tersebut:

```typescript
@InputType()
export class UpdateUserInput extends IntersectionType(
  CreateUserInput,
  AdditionalUserInfo,
) {}
```

> info **Petunjuk** Fungsi `IntersectionType()` diimpor dari package `@nestjs/graphql`.

#### Komposisi

Fungsi utilitas pemetaan tipe bersifat composable. Misalnya, kode berikut menghasilkan tipe (class) yang memiliki semua property dari tipe `CreateUserInput` kecuali `email`, dengan masing-masing diatur menjadi opsional:

```typescript
@InputType()
export class UpdateUserInput extends PartialType(
  OmitType(CreateUserInput, ['email'] as const),
) {}
```

#### Membangun sendiri

Mapped types bawaan dibangun di atas fungsi `getFieldsAndDecoratorForType()`, yang dapat Anda gunakan untuk menulis versi Anda sendiri. Fungsi ini mengembalikan field-field dari class yang dianotasi dengan `@ObjectType()`, `@InputType()`, `@InterfaceType()`, atau `@ArgsType()` (termasuk field yang diwarisi), beserta decorator class yang sesuai dengan jenisnya. Misalnya, helper berikut mengubah setiap field dari sebuah tipe menjadi daftar opsional, yang berguna untuk input filter:

```typescript
import { Type } from '@nestjs/common';
import { Field, getFieldsAndDecoratorForType, InputType } from '@nestjs/graphql';

export function FilterType<T>(classRef: Type<T>) {
  const { fields } = getFieldsAndDecoratorForType(classRef);

  @InputType({ isAbstract: true })
  abstract class FilterInput {}

  for (const field of fields) {
    const type = field.typeFn();
    Field(() => [type], { nullable: true })(FilterInput.prototype, field.name);
  }
  return FilterInput as Type<{ [K in keyof T]?: T[K][] }>;
}

@InputType()
export class RecipeFilter extends FilterType(Recipe) {}
```

> warning **Peringatan** Metadata field yang dikembalikan dibagi bersama dengan schema builder. Perlakukan metadata tersebut sebagai read-only, dan teruskan salinan opsi (misalnya, `{{ '{' }} ...field.options {{ '}' }}`) ke `@Field()`. Class tanpa decorator tipe GraphQL akan membuat `getFieldsAndDecoratorForType()` melempar `UnableToFindFieldsError`.
