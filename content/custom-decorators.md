### Custom route decorators

Nest dibangun di sekitar fitur bahasa yang disebut **decorator**. Decorator sudah mapan di banyak bahasa pemrograman, tetapi masih relatif baru di JavaScript. Untuk memahami lebih dalam cara kerja decorator, lihat [artikel ini](https://medium.com/google-developers/exploring-es7-decorators-76ecb65fb841). Berikut definisi sederhananya:

<blockquote class="external">
  Decorator ES2016 adalah ekspresi yang mengembalikan sebuah fungsi dan dapat menerima target, name, serta property descriptor sebagai argumen.
  Anda menerapkannya dengan menambahkan karakter <code>@</code> di depan decorator dan menempatkannya tepat di bagian paling atas dari elemen
  yang ingin Anda beri decorator. Decorator dapat didefinisikan untuk class, method, maupun property.
</blockquote>

#### Param decorator

Nest menyediakan sekumpulan **param decorator** yang dapat Anda gunakan di dalam HTTP route handler. Tabel berikut mencantumkan decorator tersebut beserta objek Express (atau Fastify) biasa yang diwakilinya:

<table>
  <tbody>
    <tr>
      <td><code>@Request(), @Req()</code></td>
      <td><code>req</code></td>
    </tr>
    <tr>
      <td><code>@Response(), @Res()</code></td>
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
      <td><code>@Param(param?: string)</code></td>
      <td><code>req.params</code> / <code>req.params[param]</code></td>
    </tr>
    <tr>
      <td><code>@Body(param?: string)</code></td>
      <td><code>req.body</code> / <code>req.body[param]</code></td>
    </tr>
    <tr>
      <td><code>@Query(param?: string)</code></td>
      <td><code>req.query</code> / <code>req.query[param]</code></td>
    </tr>
    <tr>
      <td><code>@Headers(param?: string)</code></td>
      <td><code>req.headers</code> / <code>req.headers[param]</code></td>
    </tr>
    <tr>
      <td><code>@Ip()</code></td>
      <td><code>req.ip</code></td>
    </tr>
    <tr>
      <td><code>@HostParam(param?: string)</code></td>
      <td><code>req.hosts</code> / <code>req.hosts[param]</code></td>
    </tr>
  </tbody>
</table>

Anda juga dapat membuat **custom decorator** sendiri. Untuk melihat mengapa hal ini berguna, pertimbangkan pola umum dalam aplikasi Node.js: property dilampirkan ke objek **request** lalu diekstrak secara manual di setiap route handler, dengan kode seperti berikut:

```typescript
const user = req.user;
```

Agar kode Anda lebih mudah dibaca dan transparan, Anda dapat membuat decorator `@User()` dan menggunakannya kembali di seluruh controller Anda:

```typescript
@@filename(user.decorator)
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const User = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
```

Anda kemudian dapat menggunakannya di mana pun Anda membutuhkannya:

```typescript
@@filename()
@Get()
async findOne(@User() user: UserEntity) {
  console.log(user);
}
@@switch
@Get()
@Bind(User())
async findOne(user) {
  console.log(user);
}
```

#### Meneruskan data

Saat perilaku decorator Anda bergantung pada kondisi tertentu, gunakan parameter `data` untuk meneruskan argumen ke fungsi factory decorator tersebut. Salah satu kasus penggunaannya adalah custom decorator yang mengekstrak property dari objek request berdasarkan kunci. Misalnya, lapisan [autentikasi](/security/authentication#membaca-pengguna-saat-ini) Anda memvalidasi request dan melampirkan entity pengguna ke objek request. Entity pengguna untuk request yang terautentikasi mungkin terlihat seperti ini:

```json
{
  "id": 101,
  "firstName": "Alan",
  "lastName": "Turing",
  "email": "alan@email.com",
  "roles": ["admin"]
}
```

Mari kita definisikan sebuah decorator yang menerima nama property sebagai kunci dan mengembalikan nilai terkait jika ada (atau `undefined` jika tidak ada, atau jika objek `user` belum dibuat):

```typescript
@@filename(user.decorator)
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const User = createParamDecorator(
  (data: string, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;

    return data ? user?.[data] : user;
  },
);
@@switch
import { createParamDecorator } from '@nestjs/common';

export const User = createParamDecorator((data, ctx) => {
  const request = ctx.switchToHttp().getRequest();
  const user = request.user;

  return data ? user && user[data] : user;
});
```

Anda kemudian dapat mengakses property tertentu melalui decorator `@User()` di dalam controller:

```typescript
@@filename()
@Get()
async findOne(@User('firstName') firstName: string) {
  console.log(`Hello ${firstName}`);
}
@@switch
@Get()
@Bind(User('firstName'))
async findOne(firstName) {
  console.log(`Hello ${firstName}`);
}
```

Anda dapat menggunakan decorator yang sama dengan kunci berbeda untuk mengakses property yang berbeda. Jika objek `user` dalam atau kompleks, hal ini menjaga implementasi route handler tetap lebih sederhana dan mudah dibaca.

> info **Petunjuk** `createParamDecorator<T>()` bersifat generik, sehingga Anda dapat menegakkan type safety secara eksplisit, misalnya `createParamDecorator<string>((data, ctx) => ...)`. Sebagai alternatif, tentukan tipe parameter pada fungsi factory, misalnya `createParamDecorator((data: string, ctx) => ...)`. Jika Anda menghilangkan keduanya, `data` akan bertipe `any`.

#### Bekerja dengan pipe

Nest memperlakukan custom param decorator sama seperti decorator bawaan (`@Body()`, `@Param()`, dan `@Query()`). Ini berarti pipe juga dijalankan untuk parameter yang dianotasikan dengan custom decorator (dalam contoh kita, argumen `user`). Anda juga dapat menerapkan pipe secara langsung pada custom decorator:

```typescript
@@filename()
@Get()
async findOne(
  @User(new ValidationPipe({ validateCustomDecorators: true }))
  user: UserEntity,
) {
  console.log(user);
}
@@switch
@Get()
@Bind(User(new ValidationPipe({ validateCustomDecorators: true })))
async findOne(user) {
  console.log(user);
}
```

> info **Petunjuk** Secara bawaan, `ValidationPipe` tidak memvalidasi argumen yang dianotasikan dengan custom decorator. Itulah sebabnya contoh di atas menetapkan opsi `validateCustomDecorators` menjadi `true`.

Custom decorator juga menerima opsi `schema` dari parameter decorator bawaan. Teruskan schema yang kompatibel dengan [Standard Schema](https://standardschema.dev/), seperti schema Zod, dan `StandardSchemaValidationPipe` dengan opsi `validateCustomDecorators` yang diaktifkan akan memvalidasi nilai decorator terhadap schema tersebut:

```typescript
@Get()
async findOne(@User('email', { schema: z.email() }) email: string) {
  console.log(email);
}
```

Lihat [Validating custom decorators](/application/validation#memvalidasi-decorator-kustom) untuk detail lebih lanjut.

#### Komposisi decorator

Nest menyediakan helper `applyDecorators()` untuk menggabungkan beberapa decorator. Misalnya, misalkan Anda ingin menggabungkan semua decorator terkait autentikasi menjadi satu decorator:

```typescript
@@filename(auth.decorator)
import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';

export function Auth(...roles: Role[]) {
  return applyDecorators(
    SetMetadata('roles', roles),
    UseGuards(AuthGuard, RolesGuard),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ description: 'Unauthorized' }),
  );
}
@@switch
import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';

export function Auth(...roles) {
  return applyDecorators(
    SetMetadata('roles', roles),
    UseGuards(AuthGuard, RolesGuard),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ description: 'Unauthorized' }),
  );
}
```

Anda kemudian dapat menggunakan custom decorator `@Auth()` ini sebagai berikut:

```typescript
@Get('users')
@Auth('admin')
findAllUsers() {}
```

Ini menerapkan keempat decorator dalam satu deklarasi.

> warning **Peringatan** Decorator `@ApiHideProperty()` dari package `@nestjs/swagger` tidak dapat dikomposisikan dan tidak berfungsi dengan benar dengan fungsi `applyDecorators()`.
