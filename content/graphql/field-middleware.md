### Field middleware

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Field middleware memungkinkan Anda menjalankan kode sembarang **sebelum atau sesudah** sebuah field di-resolve. Anda dapat menggunakan field middleware untuk mengonversi hasil dari sebuah field, memvalidasi argumen dari sebuah field, atau memeriksa peran di tingkat field (misalnya, peran yang diperlukan untuk mengakses field tempat fungsi middleware tersebut dijalankan).

Anda dapat menghubungkan beberapa fungsi middleware ke sebuah field. Dalam kasus ini, fungsi-fungsi tersebut dipanggil secara berurutan dalam sebuah rantai, di mana setiap middleware memutuskan apakah akan memanggil middleware berikutnya. Urutan fungsi di dalam array `middleware` sangat penting. Fungsi pertama adalah lapisan terluar, sehingga berjalan paling awal dan selesai paling akhir (mirip dengan package `graphql-middleware`). Fungsi kedua adalah lapisan berikutnya di dalam, sehingga berjalan kedua dan selesai kedua dari terakhir.

#### Memulai

Mari kita mulai dengan membuat middleware sederhana yang mencatat nilai field sebelum dikirim kembali ke klien:

```typescript
import { FieldMiddleware, MiddlewareContext, NextFn } from '@nestjs/graphql';

const loggerMiddleware: FieldMiddleware = async (
  ctx: MiddlewareContext,
  next: NextFn,
) => {
  const value = await next();
  console.log(value);
  return value;
};
```

> info **Petunjuk** `MiddlewareContext` adalah sebuah objek yang terdiri dari argumen-argumen yang sama seperti yang biasanya diterima oleh fungsi resolver GraphQL (`{{ '{' }} source, args, context, info {{ '}' }}`), sedangkan `NextFn` adalah fungsi yang mengeksekusi middleware berikutnya di dalam stack (terikat pada field ini) atau field resolver yang sebenarnya.

> warning **Peringatan** Fungsi field middleware tidak dapat menginjeksi dependensi atau mengakses container DI Nest. Fungsi ini dirancang agar ringan dan tidak boleh melakukan operasi yang berpotensi memakan waktu lama (seperti mengambil data dari database). Jika Anda perlu memanggil layanan eksternal atau melakukan query ke sumber data, lakukanlah di dalam guard atau interceptor yang terikat pada root query atau mutation handler, lalu tetapkan hasilnya ke objek `context`. Setelah itu, Anda dapat mengaksesnya dari dalam field middleware (melalui objek `MiddlewareContext`).

Field middleware harus sesuai dengan interface `FieldMiddleware`. Pada contoh di atas, pertama-tama kita memanggil fungsi `next()` (yang mengeksekusi field resolver sebenarnya dan mengembalikan nilai field), lalu mencatat nilai ini ke terminal. Nilai yang dikembalikan dari fungsi middleware menggantikan nilai field (jika middleware mengembalikan `undefined`, nilai dari `next()` yang digunakan). Karena kita tidak ingin mengubah apa pun, kita mengembalikan nilai aslinya.

Setelah ini siap, daftarkan middleware secara langsung di dalam decorator `@Field()`:

```typescript
@ObjectType()
export class Recipe {
  @Field({ middleware: [loggerMiddleware] })
  title: string;
}
```

Sekarang, setiap kali Anda me-request field `title` dari tipe objek `Recipe`, nilai asli field tersebut akan dicatat ke konsol.

> info **Petunjuk** Untuk mempelajari cara mengimplementasikan sistem izin tingkat field dengan fitur [extensions](/graphql/extensions), lihat [menggunakan metadata kustom](/graphql/extensions#menggunakan-metadata-kustom).

> warning **Peringatan** Field middleware hanya dapat diterapkan pada class `ObjectType`. Untuk detail lebih lanjut, lihat [issue GitHub ini](https://github.com/nestjs/graphql/issues/2446).

Seperti yang disebutkan di atas, Anda dapat mengontrol nilai field dari dalam fungsi middleware. Untuk tujuan demonstrasi, mari kita ubah judul resep menjadi huruf kapital (jika ada):

```typescript
const value = await next();
return value?.toUpperCase();
```

Dalam kasus ini, setiap judul akan otomatis diubah menjadi huruf kapital saat di-request.

Demikian pula, Anda dapat mengikat field middleware ke field resolver kustom (method yang dianotasi dengan decorator `@ResolveField()`):

```typescript
@ResolveField(() => String, { middleware: [loggerMiddleware] })
title() {
  return 'Placeholder';
}
```

> warning **Peringatan** Jika enhancer diaktifkan pada tingkat field resolver (lihat [menjalankan enhancer di tingkat field resolver](/graphql/other-features#execute-enhancers-at-the-field-resolver-level)), fungsi field middleware berjalan sebelum interceptor, guard, dll., **yang terikat pada method** (tetapi setelah enhancer tingkat root yang didaftarkan untuk query atau mutation handler).

#### Menerapkan middleware dengan decorator

Sebagai alternatif, terapkan field middleware dengan decorator `@UseFieldMiddleware()`. Decorator ini bekerja pada field maupun field resolver, dan dapat ditempatkan di atas atau di bawah decorator `@Field()` atau `@ResolveField()`:

```typescript
@ObjectType()
export class Recipe {
  @Field()
  @UseFieldMiddleware(loggerMiddleware)
  title: string;
}

@ResolveField(() => String)
@UseFieldMiddleware(loggerMiddleware)
description() {
  return 'Placeholder';
}
```

Karena merupakan decorator terpisah, Anda dapat menggabungkannya dengan decorator lain dalam sebuah composed decorator:

```typescript
export function Auth(...roles: Role[]) {
  return applyDecorators(
    Extensions({ roles }),
    UseFieldMiddleware(checkRoleMiddleware),
  );
}
```

#### Global field middleware

Selain mengikat middleware secara langsung ke field tertentu, Anda dapat mendaftarkan satu atau lebih fungsi middleware secara global. Global middleware secara otomatis dihubungkan ke semua field dari tipe objek Anda.

```typescript
GraphQLModule.forRoot({
  autoSchemaFile: 'schema.gql',
  buildSchemaOptions: {
    fieldMiddleware: [loggerMiddleware],
  },
}),
```

> info **Petunjuk** Fungsi field middleware yang didaftarkan secara global berjalan **sebelum** yang didaftarkan secara lokal. Middleware lokal yang diteruskan melalui opsi `middleware` dari `@Field()` atau `@ResolveField()` berjalan sebelum middleware yang diterapkan dengan `@UseFieldMiddleware()`, yang berjalan sesuai urutan yang diberikan (ketika decorator ditumpuk, yang paling bawah berjalan terlebih dahulu, seperti pada `@UseGuards()`).
