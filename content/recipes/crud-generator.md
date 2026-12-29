### Generator CRUD (khusus TypeScript)

Sepanjang siklus hidup sebuah proyek, membangun fitur baru sering kali berarti menambahkan resource baru ke dalam aplikasi. Setiap resource baru biasanya memerlukan serangkaian operasi berulang yang sama.

#### Pengantar

Pertimbangkan skenario dunia nyata saat Anda perlu mengekspos endpoint CRUD untuk dua entity, **User** dan **Product**. Dengan mengikuti praktik terbaik, Anda harus melakukan beberapa operasi untuk setiap entity:

- Membuat module (`nest g mo`) agar kode tetap terorganisasi dan menetapkan batasan yang jelas (mengelompokkan komponen yang saling terkait)
- Membuat controller (`nest g co`) untuk mendefinisikan route CRUD (atau query/mutation untuk aplikasi GraphQL)
- Membuat service (`nest g s`) untuk mengimplementasikan dan mengisolasi logika bisnis
- Membuat class/interface entity untuk merepresentasikan bentuk data resource
- Membuat Data Transfer Object (atau input untuk aplikasi GraphQL) untuk mendefinisikan cara data dikirim melalui jaringan

Untuk mempercepat proses berulang ini, [Nest CLI](/cli/overview) menyediakan generator (schematic) yang menghasilkan seluruh kode boilerplate tersebut secara otomatis.

> info **Catatan** Schematic ini mendukung pembuatan controller **HTTP**, controller **Microservice**, resolver **GraphQL** (baik code first maupun schema first), dan **WebSocket** Gateway.

#### Membuat resource baru

Untuk membuat resource baru, jalankan perintah berikut di direktori root proyek Anda:

```shell
$ nest g resource
```

Perintah `nest g resource` tidak hanya membuat blok penyusun NestJS (class module, service, dan controller), tetapi juga sebuah class entity, class DTO, serta berkas pengujian (`.spec`).

Berikut adalah berkas controller yang dihasilkan (untuk REST API):

```typescript
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.usersService.create(createUserDto);
  }

  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.usersService.update(+id, updateUserDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.usersService.remove(+id);
  }
}
```

Perintah ini juga membuat placeholder untuk semua endpoint CRUD: route untuk REST API, query dan mutation untuk GraphQL, serta message handler untuk microservice maupun WebSocket gateway.

> info **Catatan** Class service yang dihasilkan **tidak** terikat pada **ORM (atau sumber data)** tertentu, sehingga generator ini cukup generik untuk memenuhi kebutuhan proyek apa pun. Secara default, semua method berisi placeholder yang dapat Anda isi dengan sumber data khusus proyek Anda.

Demikian pula, untuk membuat resolver bagi aplikasi GraphQL, pilih `GraphQL (code first)` (atau `GraphQL (schema first)`) sebagai transport layer Anda.

Dalam kasus ini, Nest membuat class resolver alih-alih controller REST API:

```shell
$ nest g resource users

> ? What transport layer do you use? GraphQL (code first)
> ? Would you like to generate CRUD entry points? Yes
> CREATE src/users/users.module.ts (224 bytes)
> CREATE src/users/users.resolver.spec.ts (525 bytes)
> CREATE src/users/users.resolver.ts (1109 bytes)
> CREATE src/users/users.service.spec.ts (453 bytes)
> CREATE src/users/users.service.ts (625 bytes)
> CREATE src/users/dto/create-user.input.ts (195 bytes)
> CREATE src/users/dto/update-user.input.ts (281 bytes)
> CREATE src/users/entities/user.entity.ts (187 bytes)
> UPDATE src/app.module.ts (312 bytes)
```

> info **Petunjuk** Untuk melewati pembuatan berkas pengujian, sertakan flag `--no-spec`, seperti berikut: `nest g resource users --no-spec`.

> info **Petunjuk** Untuk menjawab pertanyaan menggunakan opsi, sertakan `--type` (`rest`, `graphql-code-first`, `graphql-schema-first`, `microservice`, atau `ws`) dan `--crud` atau `--no-crud`, misalnya `nest g resource users --type rest --crud`. Tanpa terminal, di lingkungan CI, atau dengan `--no-interactive`, CLI tidak akan bertanya: CLI akan menggunakan nilai default (`--type rest`, `--crud`) dan menampilkannya.

Seperti yang ditunjukkan di bawah ini, perintah ini tidak hanya membuat semua boilerplate mutation dan query, tetapi juga menghubungkan semuanya menggunakan `UsersService`, entity `User`, dan DTO terkait.

```typescript
import { Resolver, Query, Mutation, Args, Int } from '@nestjs/graphql';
import { UsersService } from './users.service.js';
import { User } from './entities/user.entity.js';
import { CreateUserInput } from './dto/create-user.input.js';
import { UpdateUserInput } from './dto/update-user.input.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private readonly usersService: UsersService) {}

  @Mutation(() => User)
  createUser(@Args('createUserInput') createUserInput: CreateUserInput) {
    return this.usersService.create(createUserInput);
  }

  @Query(() => [User], { name: 'users' })
  findAll() {
    return this.usersService.findAll();
  }

  @Query(() => User, { name: 'user' })
  findOne(@Args('id', { type: () => Int }) id: number) {
    return this.usersService.findOne(id);
  }

  @Mutation(() => User)
  updateUser(@Args('updateUserInput') updateUserInput: UpdateUserInput) {
    return this.usersService.update(updateUserInput.id, updateUserInput);
  }

  @Mutation(() => User)
  removeUser(@Args('id', { type: () => Int }) id: number) {
    return this.usersService.remove(id);
  }
}
```
