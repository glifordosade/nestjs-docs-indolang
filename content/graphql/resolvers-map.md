### Resolver

Resolver menyediakan instruksi untuk mengubah operasi [GraphQL](https://graphql.org/) (query, mutation, atau subscription) menjadi data. Resolver mengembalikan data dalam bentuk yang ditentukan di schema, baik secara sinkron maupun sebagai promise yang diselesaikan menjadi hasil dengan bentuk tersebut. Biasanya, Anda membuat **resolver map** secara manual. Sebaliknya, package `@nestjs/graphql` menghasilkan resolver map secara otomatis dari metadata yang disediakan oleh decorator yang Anda gunakan untuk menganotasi class. Untuk mendemonstrasikan cara membuat GraphQL API dengan package ini, kita akan membangun API penulis sederhana.

#### Code first

Dalam pendekatan code first, Anda tidak menulis schema GraphQL dalam SDL secara manual. Sebagai gantinya, Anda menggunakan decorator TypeScript untuk menghasilkan SDL dari definisi class TypeScript. Package `@nestjs/graphql` membaca metadata yang didefinisikan melalui decorator tersebut dan menghasilkan schema untuk Anda.

#### Object type

Sebagian besar definisi dalam schema GraphQL adalah **object type**. Setiap object type yang Anda definisikan harus merepresentasikan objek domain yang mungkin perlu berinteraksi dengan klien aplikasi. Misalnya, API contoh kita perlu mengambil daftar penulis dan postingan mereka, sehingga kita mendefinisikan tipe `Author` dan tipe `Post`.

Dengan pendekatan schema first, Anda akan mendefinisikan tipe `Author` dalam SDL seperti ini:

```graphql
type Author {
  id: Int!
  firstName: String
  lastName: String
  posts: [Post!]!
}
```

Dengan pendekatan code first, Anda mendefinisikan schema dengan class TypeScript dan menganotasi field-nya dengan decorator TypeScript. Padanan dari SDL di atas dalam pendekatan code first adalah:

```typescript
@@filename(authors/models/author.model)
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { Post } from '../../posts/models/post.model.js';

@ObjectType()
export class Author {
  @Field(type => Int)
  id: number;

  @Field({ nullable: true })
  firstName?: string;

  @Field({ nullable: true })
  lastName?: string;

  @Field(type => [Post])
  posts: Post[];
}
```

> info **Petunjuk** Sistem refleksi metadata TypeScript memiliki beberapa keterbatasan. Misalnya, sistem ini tidak dapat menentukan property apa saja yang dimiliki sebuah class, atau apakah suatu property bersifat opsional atau wajib. Karena keterbatasan ini, Anda harus menggunakan decorator `@Field()` pada class definisi schema Anda untuk menyediakan metadata tentang tipe GraphQL dan sifat opsional setiap field, atau menggunakan [plugin CLI](/graphql/cli-plugin) untuk menghasilkan metadata ini bagi Anda.

Object type `Author`, seperti class lainnya, terdiri dari kumpulan field yang masing-masing mendeklarasikan sebuah tipe. Tipe sebuah field berhubungan dengan [tipe GraphQL](https://graphql.org/learn/schema/), yang dapat berupa object type lain atau tipe scalar. Tipe scalar GraphQL adalah tipe primitif (seperti `ID`, `String`, `Boolean`, atau `Int`) yang menghasilkan satu nilai tunggal.

> info **Petunjuk** Selain tipe scalar bawaan GraphQL, Anda dapat mendefinisikan [tipe scalar kustom](/graphql/scalars).

Definisi object type `Author` di atas menyebabkan Nest **menghasilkan** SDL yang ditampilkan sebelumnya:

```graphql
type Author {
  id: Int!
  firstName: String
  lastName: String
  posts: [Post!]!
}
```

Decorator `@Field()` menerima fungsi tipe opsional (misalnya, `type => Int`), dan secara opsional sebuah objek opsi.

Fungsi tipe wajib diberikan ketika pemetaan antara sistem tipe TypeScript dan sistem tipe GraphQL bersifat ambigu. Secara khusus, fungsi ini **tidak** wajib untuk tipe `string` dan `boolean`, tetapi **wajib** untuk `number`, yang dapat dipetakan ke `Int` atau `Float` GraphQL (tanpa fungsi tipe, `number` dipetakan ke `Float` secara default). Fungsi tipe mengembalikan tipe GraphQL yang diinginkan, seperti yang ditunjukkan pada contoh di seluruh bab ini.

Objek opsi dapat memiliki salah satu pasangan key/value berikut:

- `nullable`: apakah field bersifat nullable (di `@nestjs/graphql`, setiap field bersifat non-nullable secara default); `boolean`
- `description`: deskripsi field; `string`
- `deprecationReason`: menandai field sebagai deprecated (usang); `string`

Sebagai contoh:

```typescript
@Field({ description: `Book title`, deprecationReason: 'Not useful in v2 schema' })
title: string;
```

> info **Petunjuk** Anda juga dapat menambahkan deskripsi ke, atau menandai deprecated pada, seluruh object type: `@ObjectType({{ '{' }} description: 'Author model' {{ '}' }})`. Demikian pula, jika aplikasi Anda melayani [beberapa endpoint GraphQL](/graphql/quick-start#beberapa-endpoint), Anda dapat membatasi cakupan sebuah tipe ke module tertentu: `@ObjectType({{ '{' }} registerIn: () => AuthorsModule {{ '}' }})`.

Ketika field berupa array, Anda harus menunjukkan tipe array di dalam fungsi tipe pada decorator `@Field()`, seperti ditunjukkan di bawah ini:

```typescript
@Field(type => [Post])
posts: Post[];
```

> info **Petunjuk** Notasi tanda kurung array (`[ ]`) menunjukkan kedalaman array. Misalnya, `[[Int]]` merepresentasikan matriks integer.

Untuk mendeklarasikan bahwa item di dalam array (bukan array itu sendiri) bersifat nullable, atur property `nullable` ke `'items'` seperti ditunjukkan di bawah ini:

```typescript
@Field(type => [Post], { nullable: 'items' })
posts: Post[];
```

> info **Petunjuk** Jika baik array maupun itemnya bersifat nullable, atur `nullable` ke `'itemsAndList'`.

Dengan adanya object type `Author`, mari kita definisikan object type `Post`.

```typescript
@@filename(posts/models/post.model)
import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Post {
  @Field(type => Int)
  id: number;

  @Field()
  title: string;

  @Field(type => Int, { nullable: true })
  votes?: number;
}
```

Object type `Post` menghasilkan bagian schema GraphQL berikut dalam SDL:

```graphql
type Post {
  id: Int!
  title: String!
  votes: Int
}
```

#### Resolver code first

Pada titik ini, kita telah mendefinisikan objek (definisi tipe) yang dapat ada dalam grafik data kita, tetapi klien belum memiliki cara untuk berinteraksi dengannya. Untuk mengatasinya, kita memerlukan class resolver. Dalam pendekatan code first, class resolver mendefinisikan fungsi resolver **sekaligus** menghasilkan **tipe Query**. Contoh di bawah menunjukkan caranya:

```typescript
@@filename(authors/authors.resolver)
@Resolver(() => Author)
export class AuthorsResolver {
  constructor(
    private authorsService: AuthorsService,
    private postsService: PostsService,
  ) {}

  @Query(() => Author)
  async author(@Args('id', { type: () => Int }) id: number) {
    return this.authorsService.findOneById(id);
  }

  @ResolveField()
  async posts(@Parent() author: Author) {
    const { id } = author;
    return this.postsService.findAll({ authorId: id });
  }
}
```

> info **Petunjuk** Semua decorator (misalnya, `@Resolver`, `@ResolveField`, `@Args`, dll.) diekspor dari package `@nestjs/graphql`.

Anda dapat mendefinisikan beberapa class resolver, dan Nest menggabungkannya saat runtime. Lihat bagian [Module](/graphql/resolvers#module) di bawah untuk informasi lebih lanjut tentang pengorganisasian kode.

> warning **Catatan** Logika di dalam class `AuthorsService` dan `PostsService` bisa sesederhana atau serumit yang diperlukan. Tujuan dari contoh ini adalah menunjukkan cara membangun resolver dan bagaimana resolver berinteraksi dengan provider lain.

`AuthorsResolver` di atas mendefinisikan satu fungsi resolver query dan satu fungsi resolver field. Untuk membuat resolver, buat sebuah class dengan fungsi resolver sebagai method, lalu anotasi class tersebut dengan decorator `@Resolver()`.

Method `author()` adalah handler query yang mengembalikan objek author untuk `id` yang dikirim dalam request. Untuk menandai method sebagai handler query, gunakan decorator `@Query()`.

Argumen yang diteruskan ke decorator `@Resolver()` bersifat opsional, tetapi berperan penting begitu grafik Anda menjadi lebih kompleks: argumen ini menyediakan objek induk (parent) yang digunakan oleh fungsi resolver field saat menelusuri grafik objek ke bawah.

Karena class ini menyertakan fungsi **field resolver** (untuk property `posts` dari object type `Author`), Anda **harus** meneruskan nilai ke decorator `@Resolver()` yang menunjukkan tipe induk (yaitu, class `ObjectType` yang sesuai) untuk semua field resolver yang didefinisikan di dalam class tersebut. Field resolver memerlukan akses ke objek induk (objek tempat field yang sedang di-resolve berada). Di sini, field resolver mengisi array `posts` seorang author dengan memanggil sebuah service menggunakan `id` author tersebut, itulah sebabnya objek induk harus diidentifikasi pada decorator `@Resolver()`. Decorator parameter method `@Parent()` kemudian mengekstrak referensi ke objek induk tersebut di dalam field resolver.

Anda dapat mendefinisikan beberapa fungsi resolver `@Query()` (baik di dalam class ini maupun di class resolver lain). Semuanya digabungkan menjadi satu definisi **tipe Query** tunggal dalam SDL yang dihasilkan, beserta entri yang sesuai di dalam resolver map. Hal ini memungkinkan Anda mendefinisikan query dekat dengan model dan service yang digunakannya, serta menjaganya tetap terorganisir dengan baik di dalam module.

> info **Petunjuk** Nest CLI menyediakan generator (schematic) yang menghasilkan **seluruh kode boilerplate** untuk Anda. Lihat resep [generator CRUD](/recipes/crud-generator) untuk detailnya.

#### Nama tipe Query

Dalam contoh di atas, decorator `@Query()` mengambil nama query GraphQL dari nama method. Sebagai contoh, perhatikan konstruksi berikut dari contoh di atas:

```typescript
@Query(() => Author)
async author(@Args('id', { type: () => Int }) id: number) {
  return this.authorsService.findOneById(id);
}
```

Ini menghasilkan entri berikut untuk query author di dalam schema (query menggunakan nama yang sama dengan method):

```graphql
type Query {
  author(id: Int!): Author!
}
```

> info **Petunjuk** Pelajari lebih lanjut tentang [query GraphQL](https://graphql.org/learn/queries/).

Secara konvensi, nama-nama ini dipisahkan. Misalnya, Anda dapat menamai method handler query `getAuthor()` tetapi tetap mengekspos query sebagai `author`. Hal yang sama berlaku untuk field resolver. Untuk melakukannya, teruskan nama pemetaan sebagai argumen ke decorator `@Query()` dan `@ResolveField()`, seperti ditunjukkan di bawah ini:

```typescript
@@filename(authors/authors.resolver)
@Resolver(() => Author)
export class AuthorsResolver {
  constructor(
    private authorsService: AuthorsService,
    private postsService: PostsService,
  ) {}

  @Query(() => Author, { name: 'author' })
  async getAuthor(@Args('id', { type: () => Int }) id: number) {
    return this.authorsService.findOneById(id);
  }

  @ResolveField('posts', () => [Post])
  async getPosts(@Parent() author: Author) {
    const { id } = author;
    return this.postsService.findAll({ authorId: id });
  }
}
```

Method handler `getAuthor()` di atas menghasilkan bagian schema GraphQL berikut dalam SDL:

```graphql
type Query {
  author(id: Int!): Author!
}
```

#### Opsi decorator Query

Objek opsi pada decorator `@Query()` (tempat kita meneruskan `{{ '{' }}name: 'author'{{ '}' }}` di atas) menerima sejumlah pasangan key/value:

- `name`: nama query; berupa `string`
- `description`: deskripsi yang digunakan untuk menghasilkan dokumentasi schema GraphQL (misalnya, di GraphiQL); berupa `string`
- `deprecationReason`: menandai query sebagai deprecated di metadata schema (misalnya, ditampilkan di GraphiQL); berupa `string`
- `nullable`: apakah query dapat mengembalikan response data null; `boolean`, `'items'`, atau `'itemsAndList'` (lihat di atas untuk detail mengenai `'items'` dan `'itemsAndList'`)

#### Opsi decorator Args

Gunakan decorator `@Args()` untuk mengekstrak argumen dari request agar dapat digunakan di dalam method handler. Ini bekerja serupa dengan [ekstraksi parameter route REST](/controllers#parameter-route).

Biasanya, decorator `@Args()` tidak memerlukan objek opsi. Misalnya, jika sebuah identifier bertipe string, konstruksi berikut sudah cukup: decorator ini mengambil field bernama tersebut dari request GraphQL yang masuk untuk digunakan sebagai argumen method.

```typescript
@Args('id') id: string
```

Method `getAuthor()` menggunakan tipe `number`, yang menimbulkan tantangan: tipe `number` TypeScript tidak membawa informasi yang cukup tentang representasi GraphQL yang diharapkan (misalnya, `Int` vs. `Float`). Oleh karena itu, Anda harus meneruskan referensi tipe secara **eksplisit**, di dalam objek opsi yang diteruskan sebagai argumen kedua ke decorator `@Args()`:

```typescript
@Query(() => Author, { name: 'author' })
async getAuthor(@Args('id', { type: () => Int }) id: number) {
  return this.authorsService.findOneById(id);
}
```

Objek opsi menerima pasangan key/value opsional berikut:

- `type`: fungsi yang mengembalikan tipe GraphQL
- `defaultValue`: nilai default; `any`
- `description`: metadata deskripsi; `string`
- `deprecationReason`: untuk menandai field sebagai deprecated dan menyediakan metadata yang menjelaskan alasannya; `string`
- `nullable`: apakah field bersifat nullable

Method handler query dapat menerima beberapa argumen. Misalnya, untuk mengambil author berdasarkan `firstName` dan `lastName`, panggil `@Args()` dua kali:

```typescript
getAuthor(
  @Args('firstName', { nullable: true }) firstName?: string,
  @Args('lastName', { defaultValue: '' }) lastName?: string,
) {}
```

> info **Petunjuk** Untuk field GraphQL yang nullable seperti `firstName`, Anda tidak perlu menambahkan `null` atau `undefined` ke tipe TypeScript field tersebut. Namun, perlu diketahui bahwa field nullable memungkinkan nilai-nilai ini masuk ke resolver Anda, jadi Anda perlu menanganinya di sana.

#### Class argumen khusus

Dengan pemanggilan `@Args()` secara inline, kode seperti contoh di atas cepat menjadi membengkak. Sebagai gantinya, Anda dapat membuat class argumen khusus `GetAuthorArgs` dan mengaksesnya di dalam method handler sebagai berikut:

```typescript
@Args() args: GetAuthorArgs
```

Buat class `GetAuthorArgs` menggunakan `@ArgsType()` seperti ditunjukkan di bawah ini:

```typescript
@@filename(authors/dto/get-author.args)
import { MinLength } from 'class-validator';
import { Field, ArgsType } from '@nestjs/graphql';

@ArgsType()
export class GetAuthorArgs {
  @Field({ nullable: true })
  firstName?: string;

  @Field({ defaultValue: '' })
  @MinLength(3)
  lastName: string;
}
```

> info **Petunjuk** Sekali lagi, karena keterbatasan sistem refleksi metadata TypeScript, Anda harus menggunakan decorator `@Field()` untuk menunjukkan tipe dan sifat opsional, atau menggunakan [plugin CLI](/graphql/cli-plugin). Seperti sebelumnya, Anda tidak perlu menambahkan `null` atau `undefined` ke tipe field nullable `firstName`, tetapi Anda tetap perlu menangani nilai-nilai ini di dalam resolver Anda.

Ini menghasilkan bagian schema GraphQL berikut dalam SDL:

```graphql
type Query {
  author(firstName: String, lastName: String! = ""): Author!
}
```

> info **Petunjuk** Class argumen seperti `GetAuthorArgs` bekerja dengan baik bersama `ValidationPipe` (lihat [Validasi](/application/validation)).

#### Pewarisan class

Anda dapat menggunakan pewarisan class TypeScript standar untuk membuat base class yang dapat diperluas dengan fitur utilitas generik (field dan property field, validasi, dll.). Misalnya, Anda mungkin memiliki sekumpulan argumen terkait paginasi yang selalu menyertakan field standar `offset` dan `limit`, ditambah field indeks khusus tipe lainnya. Anda dapat menyiapkan hierarki class seperti yang ditunjukkan di bawah ini.

Base class `@ArgsType()`:

```typescript
@ArgsType()
class PaginationArgs {
  @Field(() => Int)
  offset: number = 0;

  @Field(() => Int)
  limit: number = 10;
}
```

Subclass khusus tipe dari base class `@ArgsType()`:

```typescript
@ArgsType()
class GetAuthorArgs extends PaginationArgs {
  @Field({ nullable: true })
  firstName?: string;

  @Field({ defaultValue: '' })
  @MinLength(3)
  lastName: string;
}
```

Pendekatan yang sama dapat diterapkan pada objek `@ObjectType()`. Definisikan property generik pada base class:

```typescript
@ObjectType()
class Character {
  @Field(() => Int)
  id: number;

  @Field()
  name: string;
}
```

Tambahkan property khusus tipe pada subclass:

```typescript
@ObjectType()
class Warrior extends Character {
  @Field()
  level: number;
}
```

Anda juga dapat menggunakan pewarisan dengan resolver, dan menggabungkannya dengan generics TypeScript untuk menjaga keamanan tipe (type safety). Misalnya, untuk membuat base class dengan query generik `findAll`, gunakan konstruksi seperti ini:

```typescript
function BaseResolver<T extends Type<unknown>>(classRef: T): any {
  @Resolver({ isAbstract: true })
  abstract class BaseResolverHost {
    @Query(() => [classRef], { name: `findAll${classRef.name}` })
    async findAll(): Promise<T[]> {
      return [];
    }
  }
  return BaseResolverHost;
}
```

Perhatikan hal berikut:

- Tipe kembalian eksplisit (`any` di atas) diperlukan; jika tidak, TypeScript akan mengeluhkan penggunaan definisi class privat. Kami menyarankan untuk mendefinisikan interface daripada menggunakan `any`.
- `Type` diimpor dari package `@nestjs/common`.
- Property `isAbstract: true` menunjukkan bahwa SDL (pernyataan Schema Definition Language) tidak boleh dibuat untuk class ini. Anda juga dapat mengatur property ini pada tipe lain untuk menonaktifkan pembuatan SDL.

Berikut cara membuat subclass konkret dari `BaseResolver`:

```typescript
@Resolver(() => Recipe)
export class RecipesResolver extends BaseResolver(Recipe) {
  constructor(private recipesService: RecipesService) {
    super();
  }
}
```

Konstruksi ini akan menghasilkan SDL berikut:

```graphql
type Query {
  findAllRecipe: [Recipe!]!
}
```

#### Generics

Kita telah melihat salah satu penggunaan generics di atas. Generics memungkinkan Anda membangun abstraksi yang dapat digunakan kembali. Misalnya, berikut adalah implementasi paginasi berbasis cursor berdasarkan [panduan paginasi GraphQL](https://graphql.org/learn/pagination/#pagination-and-edges):

```typescript
import { Field, ObjectType, Int } from '@nestjs/graphql';
import { Type } from '@nestjs/common';

interface IEdgeType<T> {
  cursor: string;
  node: T;
}

export interface IPaginatedType<T> {
  edges: IEdgeType<T>[];
  nodes: T[];
  totalCount: number;
  hasNextPage: boolean;
}

export function Paginated<T>(classRef: Type<T>): Type<IPaginatedType<T>> {
  @ObjectType(`${classRef.name}Edge`)
  abstract class EdgeType {
    @Field(() => String)
    cursor: string;

    @Field(() => classRef)
    node: T;
  }

  @ObjectType({ isAbstract: true })
  abstract class PaginatedType implements IPaginatedType<T> {
    @Field(() => [EdgeType], { nullable: true })
    edges: EdgeType[];

    @Field(() => [classRef], { nullable: true })
    nodes: T[];

    @Field(() => Int)
    totalCount: number;

    @Field()
    hasNextPage: boolean;
  }
  return PaginatedType as Type<IPaginatedType<T>>;
}
```

Dengan base class yang telah didefinisikan ini, Anda dapat membuat tipe khusus yang mewarisi perilakunya. Misalnya:

```typescript
@ObjectType()
class PaginatedAuthor extends Paginated(Author) {}
```

#### Schema first

Seperti yang disebutkan dalam bab [Memulai cepat](/graphql/quick-start), pada pendekatan schema first Anda memulai dengan mendefinisikan tipe schema secara manual dalam SDL (lihat [bahasa tipe GraphQL](https://graphql.org/learn/schema/#type-language)). Pertimbangkan definisi tipe SDL berikut.

> info **Petunjuk** Demi kenyamanan, bab ini menyimpan seluruh SDL di satu lokasi (misalnya, satu file `.graphql`, seperti yang ditunjukkan di bawah ini). Dalam praktiknya, Anda mungkin lebih memilih organisasi modular. Misalnya, Anda dapat membuat file SDL terpisah dengan definisi tipe untuk setiap entity domain, dan menyimpannya bersama service terkait, kode resolver, dan class module Nest dalam direktori khusus untuk entity tersebut. Nest menggabungkan semua definisi tipe schema individual saat runtime.

```graphql
type Author {
  id: Int!
  firstName: String
  lastName: String
  posts: [Post]
}

type Post {
  id: Int!
  title: String!
  votes: Int
}

type Query {
  author(id: Int!): Author
}
```

#### Resolver schema first

Schema di atas mengekspos satu query: `author(id: Int!): Author`.

> info **Petunjuk** Pelajari lebih lanjut tentang [query GraphQL](https://graphql.org/learn/queries/).

Sekarang buat class `AuthorsResolver` yang menyelesaikan query author:

```typescript
@@filename(authors/authors.resolver)
@Resolver('Author')
export class AuthorsResolver {
  constructor(
    private authorsService: AuthorsService,
    private postsService: PostsService,
  ) {}

  @Query()
  async author(@Args('id') id: number) {
    return this.authorsService.findOneById(id);
  }

  @ResolveField()
  async posts(@Parent() author) {
    const { id } = author;
    return this.postsService.findAll({ authorId: id });
  }
}
```

> info **Petunjuk** Semua decorator (misalnya, `@Resolver`, `@ResolveField`, `@Args`, dll.) diekspor dari package `@nestjs/graphql`.

> warning **Catatan** Logika di dalam class `AuthorsService` dan `PostsService` bisa sesederhana atau secanggih yang diperlukan. Tujuan contoh ini adalah untuk menunjukkan cara membangun resolver dan bagaimana resolver berinteraksi dengan provider lainnya.

Decorator `@Resolver()` wajib digunakan. Decorator ini menerima argumen string opsional berupa nama sebuah tipe. Nama ini wajib diberikan setiap kali class menyertakan decorator `@ResolveField()`, untuk memberi tahu Nest tipe induk mana yang terkait dengan method yang diberi decorator (tipe `Author` dalam contoh ini). Sebagai alternatif, alih-alih menerapkan `@Resolver()` pada class, Anda dapat menerapkannya pada setiap method:

```typescript
@Resolver('Author')
@ResolveField()
async posts(@Parent() author) {
  const { id } = author;
  return this.postsService.findAll({ authorId: id });
}
```

Dalam kasus ini (`@Resolver()` pada tingkat method), jika sebuah class memiliki beberapa method `@ResolveField()`, Anda harus menambahkan `@Resolver()` pada masing-masing method tersebut. Hal ini tidak dianggap sebagai praktik terbaik karena menambah overhead.

> info **Petunjuk** Argumen nama class apa pun yang diteruskan ke `@Resolver()` **tidak** memengaruhi query (decorator `@Query()`) maupun mutation (decorator `@Mutation()`).

> warning **Peringatan** Penggunaan decorator `@Resolver` pada tingkat method tidak didukung pada pendekatan **code first**.

Pada contoh di atas, decorator `@Query()` dan `@ResolveField()` dikaitkan dengan field schema GraphQL berdasarkan nama method. Misalnya, pertimbangkan konstruksi berikut dari contoh di atas:

```typescript
@Query()
async author(@Args('id') id: number) {
  return this.authorsService.findOneById(id);
}
```

Ini menghasilkan entri berikut untuk query author di dalam schema (query menggunakan nama yang sama dengan method):

```graphql
type Query {
  author(id: Int!): Author
}
```

Secara konvensional, nama-nama ini dipisahkan dengan menggunakan nama seperti `getAuthor()` atau `getPosts()` untuk method resolver. Untuk melakukannya, teruskan nama pemetaan sebagai argumen ke decorator, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(authors/authors.resolver)
@Resolver('Author')
export class AuthorsResolver {
  constructor(
    private authorsService: AuthorsService,
    private postsService: PostsService,
  ) {}

  @Query('author')
  async getAuthor(@Args('id') id: number) {
    return this.authorsService.findOneById(id);
  }

  @ResolveField('posts')
  async getPosts(@Parent() author) {
    const { id } = author;
    return this.postsService.findAll({ authorId: id });
  }
}
```

> info **Petunjuk** Nest CLI menyediakan generator (schematic) yang menghasilkan **seluruh kode boilerplate** untuk Anda. Lihat resep [generator CRUD](/recipes/crud-generator) untuk detailnya.

#### Menghasilkan tipe

Jika Anda menggunakan pendekatan schema first dan telah mengaktifkan pembuatan typing (dengan `outputAs: 'class'`, seperti yang ditunjukkan dalam bab [Memulai cepat](/graphql/quick-start)), menjalankan aplikasi akan menghasilkan file berikut di lokasi yang Anda tentukan dalam method `GraphQLModule.forRoot()`, misalnya `src/graphql.ts`:

```typescript
@@filename(graphql)
export class Author {
  id: number;
  firstName?: string;
  lastName?: string;
  posts?: Post[];
}
export class Post {
  id: number;
  title: string;
  votes?: number;
}

export abstract class IQuery {
  abstract author(id: number): Author | Promise<Author>;
}
```

Menghasilkan class (alih-alih interface default) memungkinkan Anda menggabungkan **decorator** validasi deklaratif dengan pendekatan schema first (lihat [Validasi](/application/validation)). Misalnya, Anda dapat menambahkan decorator `class-validator` ke class `CreatePostInput` yang dihasilkan, seperti yang ditunjukkan di bawah ini, untuk memberlakukan panjang string minimum dan maksimum pada field `title`:

```typescript
import { MinLength, MaxLength } from 'class-validator';

export class CreatePostInput {
  @MinLength(3)
  @MaxLength(50)
  title: string;
}
```

> warning **Perhatian** Untuk mengaktifkan validasi otomatis pada input (dan parameter) Anda, gunakan `ValidationPipe`. Pelajari lebih lanjut di bab [Validasi](/application/validation) dan [Pipes](/pipes).

Namun, decorator yang ditambahkan langsung ke file yang dihasilkan akan **ditimpa** setiap kali file tersebut dibuat ulang. Sebaliknya, buat file terpisah dan perluas class yang dihasilkan tersebut.

```typescript
import { MinLength, MaxLength } from 'class-validator';
import { Post } from '../../graphql.js';

export class CreatePostInput extends Post {
  @MinLength(3)
  @MaxLength(50)
  title: string;
}
```

#### Decorator argumen GraphQL

Anda dapat mengakses argumen resolver GraphQL standar dengan decorator khusus. Tabel di bawah ini memetakan decorator Nest ke parameter Apollo biasa yang diwakilinya.

<table>
  <tbody>
    <tr>
      <td><code>@Root()</code> dan <code>@Parent()</code></td>
      <td><code>root</code>/<code>parent</code></td>
    </tr>
    <tr>
      <td><code>@Context(param?: string)</code></td>
      <td><code>context</code> / <code>context[param]</code></td>
    </tr>
    <tr>
      <td><code>@Info(param?: string)</code></td>
      <td><code>info</code> / <code>info[param]</code></td>
    </tr>
    <tr>
      <td><code>@Args(param?: string)</code></td>
      <td><code>args</code> / <code>args[param]</code></td>
    </tr>
  </tbody>
</table>

Argumen-argumen ini memiliki arti sebagai berikut:

- `root`: objek yang berisi hasil yang dikembalikan dari resolver pada field induk, atau, dalam kasus field `Query` tingkat atas, `rootValue` yang diteruskan dari konfigurasi server.
- `context`: objek yang dibagikan oleh semua resolver dalam query tertentu; biasanya digunakan untuk menyimpan state per request.
- `info`: objek yang berisi informasi tentang status eksekusi query.
- `args`: objek dengan argumen yang diteruskan ke field dalam query.

<app-banner-observe></app-banner-observe>

#### Module

Dengan langkah-langkah di atas, kita telah menentukan secara deklaratif seluruh informasi yang dibutuhkan `GraphQLModule` untuk menghasilkan peta resolver (resolver map). `GraphQLModule` menggunakan reflection untuk memeriksa metadata yang diberikan melalui decorator, dan mengubah class menjadi peta resolver yang benar secara otomatis.

Satu-satunya hal lain yang perlu Anda lakukan adalah **menyediakan** class resolver (`AuthorsResolver`), yaitu mendaftarkannya sebagai provider di dalam module, dan mengimpor module tersebut (`AuthorsModule`) di suatu tempat agar Nest dapat menggunakannya.

Misalnya, Anda dapat melakukannya di dalam `AuthorsModule`, yang juga dapat menyediakan service lain yang diperlukan dalam konteks ini. Pastikan untuk mengimpor `AuthorsModule` di suatu tempat (misalnya, di root module, atau di module lain yang diimpor oleh root module).

```typescript
@@filename(authors/authors.module)
@Module({
  imports: [PostsModule],
  providers: [AuthorsService, AuthorsResolver],
})
export class AuthorsModule {}
```

> info **Petunjuk** Sangat membantu jika Anda mengatur kode berdasarkan **domain model** (serupa dengan cara Anda mengatur entry point di REST API). Dalam pendekatan ini, simpan model (class `ObjectType`), resolver, dan service Anda bersama-sama di dalam module Nest yang mewakili domain model, dalam satu folder per module. Saat Anda melakukan ini dan menggunakan [Nest CLI](/cli/overview) untuk menghasilkan setiap elemen, CLI akan menghubungkan bagian-bagian ini untuk Anda (menempatkan file di folder yang sesuai, menambahkan entri ke array `providers` dan `imports`, dll.).
