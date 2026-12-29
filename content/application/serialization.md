### Serialisasi

Serialisasi terjadi sebelum objek dikembalikan dalam response jaringan. Ini adalah tempat yang tepat untuk mendefinisikan aturan guna mentransformasi dan menyaring data yang dikirim ke klien. Misalnya, data sensitif seperti kata sandi harus selalu dikecualikan dari response, dan beberapa property mungkin memerlukan transformasi lebih lanjut, seperti hanya mengembalikan sebagian property dari suatu entity. Melakukan transformasi ini secara manual di setiap handler cukup melelahkan dan rawan kesalahan, serta menyulitkan untuk memastikan setiap kasus telah tertangani.

#### Ringkasan

Nest menyediakan dua interceptor bawaan yang menerapkan aturan ini secara deklaratif:

- `ClassSerializerInterceptor` menggunakan package [class-transformer](https://github.com/typestack/class-transformer). Interceptor ini mengambil nilai yang dikembalikan oleh route handler dan menerapkan fungsi `instanceToPlain()` padanya, yang mematuhi decorator `class-transformer` yang dideklarasikan pada entity atau class DTO. Bagian pertama bab ini membahas pendekatan tersebut.

- `StandardSchemaSerializerInterceptor` memvalidasi dan mentransformasi response menggunakan schema yang ditulis dalam [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), [ArkType](https://arktype.io/), atau library lain yang kompatibel dengan [Standard Schema](https://standardschema.dev/). Lihat [Serialisasi berbasis schema](#serialisasi-berbasis-schema).

> info **Petunjuk** Kedua interceptor tersebut tidak melakukan serialisasi terhadap response [StreamableFile](/http/file-upload#streaming-file).

[Response yang di-stream](/http/streaming-responses#interceptor) diserialisasi satu objek dalam satu waktu pada route HTTP: setiap objek yang dihasilkan oleh generator async, `Readable` mode objek, atau `ReadableStream` akan melewati interceptor sebelum dikirim sebagai sebaris JSON. String dan potongan biner dikirim tanpa perubahan.

#### Mengecualikan property

Misalnya Anda ingin mengecualikan property `password` dari entity pengguna pada setiap response. Berikan anotasi pada entity sebagai berikut:

```typescript
import { Exclude } from 'class-transformer';

export class UserEntity {
  id: number;
  firstName: string;
  lastName: string;

  @Exclude()
  password: string;

  constructor(partial: Partial<UserEntity>) {
    Object.assign(this, partial);
  }
}
```

Sekarang perhatikan sebuah controller dengan route handler yang mengembalikan instance dari class ini:

```typescript
@UseInterceptors(ClassSerializerInterceptor)
@Get()
findOne(): UserEntity {
  return new UserEntity({
    id: 1,
    firstName: 'John',
    lastName: 'Doe',
    password: 'password',
  });
}
```

> warning **Peringatan** Handler harus mengembalikan instance dari class tersebut. Objek JavaScript biasa, seperti `{{ '{' }} user: new UserEntity() {{ '}' }}`, tidak akan diserialisasi dengan benar. Untuk melakukan serialisasi objek biasa, lihat [Transformasi objek biasa](#transformasi-objek-biasa).

> info **Petunjuk** `ClassSerializerInterceptor` diimpor dari `@nestjs/common`.

Ketika endpoint ini diminta, klien menerima response berikut:

```json
{
  "id": 1,
  "firstName": "John",
  "lastName": "Doe"
}
```

Interceptor ini juga dapat dipasang di seluruh aplikasi (lihat [Memasang interceptor](/interceptors#mengikat-interceptor)). Secara bersama-sama, interceptor dan deklarasi class entity memastikan bahwa **setiap** route handler yang mengembalikan `UserEntity` menghilangkan property `password`, sehingga aturan ini ditegakkan di satu tempat.

#### Mengekspos property

Gunakan decorator `@Expose()` untuk memberikan nama alias bagi property, atau untuk menghitung nilai property dengan sebuah fungsi (serupa dengan **getter**), seperti yang ditunjukkan di bawah ini.

```typescript
@Expose()
get fullName(): string {
  return `${this.firstName} ${this.lastName}`;
}
```

#### Transformasi

Gunakan decorator `@Transform()` untuk transformasi data tambahan. Misalnya, konstruksi berikut mengembalikan property `name` dari `RoleEntity`, bukan keseluruhan objek.

```typescript
@Transform(({ value }) => value.name)
role: RoleEntity;
```

#### Mengoper opsi

Untuk menimpa perilaku bawaan dari fungsi transformasi, operkan opsi ke decorator `@SerializeOptions()`.

```typescript
@SerializeOptions({
  excludePrefixes: ['_'],
})
@Get()
findOne(): UserEntity {
  return new UserEntity();
}
```

> info **Petunjuk** Decorator `@SerializeOptions()` diimpor dari `@nestjs/common`.

Opsi yang dioperkan ke `@SerializeOptions()` diteruskan sebagai argumen kedua dari fungsi `instanceToPlain()` di baliknya. Pada contoh ini, semua property yang diawali dengan prefiks `_` akan dikecualikan.

#### Transformasi objek biasa

Opsi `type` pada `@SerializeOptions()` mengonversi response menjadi instance dari class yang ditentukan sebelum diserialisasi, sehingga decorator `class-transformer` milik class tersebut tetap berlaku meskipun handler mengembalikan objek biasa. Hal ini menghilangkan kebutuhan untuk membuat instance class atau memanggil `plainToInstance()` di setiap handler.

Pada contoh di bawah ini, kedua cabang kondisional mengembalikan objek JavaScript biasa, yang dikonversi menjadi instance `UserEntity` dengan decorator terkait yang diterapkan:

```typescript
@UseInterceptors(ClassSerializerInterceptor)
@SerializeOptions({ type: UserEntity })
@Get()
findOne(@Query('id', ParseIntPipe) id: number): UserEntity {
  if (id === 1) {
    return {
      id: 1,
      firstName: 'John',
      lastName: 'Doe',
      password: 'password',
    };
  }

  return {
    id: 2,
    firstName: 'Kamil',
    lastName: 'Mysliwiec',
    password: 'password2',
  };
}
```

> info **Petunjuk** Mendeklarasikan tipe kembalian handler memungkinkan TypeScript memeriksa bahwa objek biasa yang dikembalikan sesuai dengan bentuk DTO atau entity. Fungsi `plainToInstance()` tidak menyediakan pemeriksaan tipe ini, sehingga objek yang tidak sesuai dapat terlewat begitu saja.

> warning **Peringatan** Response dibentuk oleh class `type`, bukan oleh class dari nilai yang dikembalikan. Nilai yang bukan merupakan instance dari class `type`, seperti instance dari entity lain, dikonversi seperti objek biasa: decorator dari class-nya sendiri, seperti `@Exclude()`, diabaikan, dan property yang tidak dideklarasikan oleh class `type` disalin tanpa perubahan. Untuk hanya mengirim property dari class `type`, berikan decorator `@Expose()` pada masing-masing property dan tambahkan `excludeExtraneousValues: true` ke opsi decorator `@SerializeOptions()` yang sama.


#### Serialisasi berbasis schema

`StandardSchemaSerializerInterceptor` membentuk response menggunakan schema alih-alih decorator class. Schema tersebut mendeskripsikan secara tepat apa yang keluar dari API: interceptor menjalankan nilai yang dikembalikan oleh route handler melalui schema tersebut dan mengirimkan keluaran schema ke klien. Interceptor ini menerima schema apa pun yang mengimplementasikan spesifikasi [Standard Schema](https://standardschema.dev/). Contoh pada bagian ini menggunakan Zod.

Karena `z.object()` menghapus property yang tidak dideklarasikan oleh schema, schema response juga berfungsi sebagai allowlist. Schema berikut menjamin bahwa `password` pengguna tidak pernah dikirim, bahkan ketika service mengembalikan seluruh baris basis data:

```typescript
@@filename(user-response.schema)
import { z } from 'zod';

export const userResponseSchema = z.object({
  id: z.number(),
  firstName: z.string(),
  lastName: z.string(),
});

export type UserResponse = z.infer<typeof userResponseSchema>;
```

Pasang interceptor dan pilih schema menggunakan opsi `schema` pada decorator `@SerializeOptions()`:

```typescript
@@filename(users.controller)
import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  SerializeOptions,
  StandardSchemaSerializerInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { userResponseSchema } from './user-response.schema.js';
import { UsersService } from './users.service.js';

@Controller('users')
@UseInterceptors(StandardSchemaSerializerInterceptor)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get(':id')
  @SerializeOptions({ schema: userResponseSchema })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findOne(id);
  }

  @Get()
  @SerializeOptions({ schema: userResponseSchema })
  findAll() {
    return this.usersService.findAll();
  }
}
```

Service mengembalikan catatan pengguna yang menyertakan property `password`, tetapi klien hanya menerima property yang dideklarasikan:

```json
{
  "id": 1,
  "firstName": "John",
  "lastName": "Doe"
}
```

Ketika handler mengembalikan array, seperti yang dilakukan `findAll()`, interceptor menerapkan schema pada **setiap elemen**, sama seperti yang dilakukannya pada setiap objek dari [response yang di-stream](/http/streaming-responses#interceptor) pada route HTTP. Operkan schema untuk satu item, bukan schema array.

`null`, `undefined`, nilai primitif, dan response `StreamableFile` dikirim tanpa perubahan, begitu juga dengan response dari handler tanpa schema.

#### Mentransformasi response dengan schema

Transformasi schema mencakup apa yang dilakukan `@Expose()` dan `@Transform()` untuk class. Schema berikut menambahkan property `fullName` yang dihitung dan mengganti objek `role` bersarang dengan namanya:

```typescript
@@filename(user-response.schema)
import { z } from 'zod';

export const userResponseSchema = z
  .object({
    id: z.number(),
    firstName: z.string(),
    lastName: z.string(),
    role: z.object({ id: z.number(), name: z.string() }),
  })
  .transform((user) => ({
    id: user.id,
    fullName: `${user.firstName} ${user.lastName}`,
    role: user.role.name,
  }));
```

Untuk pengguna dengan peran `admin`, klien menerima:

```json
{
  "id": 1,
  "fullName": "John Doe",
  "role": "admin"
}
```

Schema yang sama yang ditulis dengan Valibot menggunakan `v.pipe()` dan `v.transform()`:

```typescript
import * as v from 'valibot';

export const userResponseSchema = v.pipe(
  v.object({
    id: v.number(),
    firstName: v.string(),
    lastName: v.string(),
    role: v.object({ id: v.number(), name: v.string() }),
  }),
  v.transform((user) => ({
    id: user.id,
    fullName: `${user.firstName} ${user.lastName}`,
    role: user.role.name,
  })),
);
```

#### Memasang serializer schema

`@SerializeOptions()` dapat digunakan sebagai decorator pada class controller maupun route handler. Schema yang diatur pada class berlaku untuk semua handler di dalamnya, dan schema yang diatur pada handler memiliki prioritas lebih tinggi:

```typescript
@Controller('users')
@UseInterceptors(StandardSchemaSerializerInterceptor)
@SerializeOptions({ schema: userResponseSchema })
export class UsersController {}
```

Untuk memasang interceptor di seluruh aplikasi, operkan instance `Reflector` kepadanya, yang digunakan oleh interceptor untuk membaca metadata `@SerializeOptions()`:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
app.useGlobalInterceptors(
  new StandardSchemaSerializerInterceptor(app.get(Reflector)),
);
```

Alternatifnya, daftarkan interceptor tersebut dengan token `APP_INTERCEPTOR`, seperti yang dijelaskan pada [Memasang interceptor](/interceptors#mengikat-interceptor), dan Nest akan menginjeksi `Reflector` untuk Anda. Handler tanpa schema tidak terpengaruh oleh interceptor global.

Konstruktor interceptor juga menerima opsi bawaan, yang berlaku ketika baik handler maupun controller-nya tidak mengatur schema:

<table>
  <tr>
    <td><code>schema</code></td>
    <td>Schema bawaan yang digunakan ketika <code>@SerializeOptions()</code> tidak menyediakannya.</td>
  </tr>
  <tr>
    <td><code>validateOptions</code></td>
    <td>Opsi yang diteruskan ke method <code>~standard.validate()</code> milik schema, untuk library yang mendukungnya. Handler dapat menimpanya dengan opsi <code>validateOptions</code> pada <code>@SerializeOptions()</code>.</td>
  </tr>
</table>

#### Kesalahan serialisasi

Response yang tidak sesuai dengan schema-nya, seperti catatan dengan property yang hilang atau bertipe salah, menandakan adanya bug di server, bukan masalah pada request. Dalam kasus tersebut, interceptor melempar error yang mencantumkan masalah dari schema tersebut, dan klien menerima response `500 Internal Server Error` alih-alih data yang diserialisasi sebagian. Pesan error, termasuk daftar masalahnya, dicatat oleh exception filter bawaan.

Contoh yang dapat dijalankan menggunakan Valibot tersedia [di sini](https://github.com/nestjs/nest/tree/master/sample/36-valibot-serializer).

#### Contoh

Contoh yang dapat dijalankan dari `ClassSerializerInterceptor` tersedia [di sini](https://github.com/nestjs/nest/tree/master/sample/21-serializer).

#### WebSockets dan Microservices

Meskipun bab ini menampilkan contoh menggunakan aplikasi HTTP (misalnya Express atau Fastify), baik `ClassSerializerInterceptor` maupun `StandardSchemaSerializerInterceptor` bekerja dengan cara yang sama untuk WebSockets dan microservices, apa pun transport yang digunakan. Pengecualiannya adalah stream: hanya pada route HTTP setiap objek yang dihasilkannya akan diserialisasi, sedangkan transport lain seperti WebSockets, microservices, dan GraphQL subscriptions menerima stream sebagaimana dikembalikan oleh handler.

#### Pelajari lebih lanjut

Baca lebih lanjut mengenai decorator dan opsi yang tersedia di repository [class-transformer](https://github.com/typestack/class-transformer). Untuk library schema, lihat dokumentasi [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), dan [ArkType](https://arktype.io/).
