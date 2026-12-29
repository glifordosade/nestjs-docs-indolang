### Passport (autentikasi)

[Passport](https://github.com/jaredhanson/passport) adalah library autentikasi Node.js yang paling populer, dikenal luas di komunitas, dan digunakan di banyak aplikasi produksi. Anda dapat mengintegrasikannya dengan aplikasi **Nest** menggunakan module `@nestjs/passport`. Secara garis besar, Passport menjalankan serangkaian langkah untuk:

- Mengautentikasi pengguna dengan memverifikasi "kredensial" mereka (seperti username/password, JSON Web Token ([JWT](https://jwt.io/)), atau token identitas dari Identity Provider)
- Mengelola state autentikasi (dengan menerbitkan token portabel seperti JWT, atau membuat [Express session](https://github.com/expressjs/session))
- Melampirkan informasi tentang pengguna yang terautentikasi ke objek `Request` untuk digunakan lebih lanjut di dalam route handler

Passport memiliki ekosistem [strategi](http://www.passportjs.org/) yang kaya yang mengimplementasikan berbagai mekanisme autentikasi. Meskipun sederhana secara konsep, pilihan strategi Passport yang tersedia sangat banyak dan beragam. Passport mengabstraksikan berbagai langkah ini ke dalam pola standar, dan module `@nestjs/passport` membungkus pola ini ke dalam konstruk Nest yang familier.

Dalam bab ini, kita akan mengimplementasikan solusi autentikasi end-to-end yang lengkap untuk server RESTful API menggunakan module-module tersebut. Anda dapat mengikuti langkah-langkah dalam bab ini untuk membangun contoh lengkapnya, dan menerapkan konsep yang sama untuk mengimplementasikan strategi Passport apa pun serta menyesuaikan skema autentikasi Anda.

#### Persyaratan autentikasi

Untuk kasus penggunaan ini, client memulai dengan melakukan autentikasi menggunakan username dan password. Setelah terautentikasi, server menerbitkan JWT yang dapat dikirim oleh client sebagai [bearer token pada authorization header](https://tools.ietf.org/html/rfc6750) pada request berikutnya untuk membuktikan autentikasi. Kita juga akan membuat route terproteksi yang hanya dapat diakses oleh request yang berisi JWT yang valid.

Kita akan mulai dengan persyaratan pertama: mengautentikasi pengguna. Setelah itu, kita akan memperluasnya dengan menerbitkan JWT. Terakhir, kita akan membuat route terproteksi yang memeriksa keberadaan JWT yang valid pada request.

Pertama, instal package yang diperlukan. Passport menyediakan strategi bernama [passport-local](https://github.com/jaredhanson/passport-local) yang mengimplementasikan mekanisme autentikasi username/password, yang sesuai untuk bagian ini dari kasus penggunaan kita.

```bash
$ npm install --save @nestjs/passport passport passport-local
$ npm install --save-dev @types/passport-local
```

> warning **Perhatian** Untuk strategi Passport **apa pun** yang Anda pilih, Anda selalu memerlukan package `@nestjs/passport` dan `passport`. Anda juga memerlukan package khusus strategi (misalnya, `passport-jwt` atau `passport-local`) yang mengimplementasikan strategi autentikasi yang sedang Anda bangun. Anda juga dapat menginstal definisi tipe untuk strategi tersebut, seperti yang ditunjukkan di atas dengan `@types/passport-local`, untuk mendapatkan pemeriksaan tipe dan bantuan editor saat menulis kode TypeScript.

#### Mengimplementasikan strategi Passport

Kita sekarang siap mengimplementasikan fitur autentikasi. Kita akan mulai dengan gambaran umum proses yang digunakan untuk strategi Passport **apa pun**. Akan sangat membantu jika menganggap Passport sebagai framework mini tersendiri. Passport mengabstraksikan proses autentikasi menjadi beberapa langkah dasar yang Anda sesuaikan berdasarkan strategi yang diimplementasikan. Disebut mirip framework karena Anda mengonfigurasinya dengan memberikan parameter kustomisasi (sebagai objek JSON biasa) dan kode kustom dalam bentuk callback function, yang dipanggil Passport pada waktu yang tepat. Module `@nestjs/passport` membungkus framework ini dalam package bergaya Nest, sehingga terintegrasi secara alami ke dalam aplikasi Nest. Kita akan menggunakan `@nestjs/passport` di bawah ini, tetapi pertama-tama mari kita lihat cara kerja **vanilla Passport**.

Dalam vanilla Passport, Anda mengonfigurasi sebuah strategi dengan menyediakan dua hal:

1. Sekumpulan opsi yang spesifik untuk strategi tersebut. Misalnya, dalam strategi JWT, Anda mungkin menyediakan secret untuk menandatangani token.
2. Sebuah "verify callback", tempat Anda memberi tahu Passport cara berinteraksi dengan penyimpanan pengguna Anda (tempat Anda mengelola akun pengguna). Di sini, Anda memverifikasi apakah pengguna ada (dan/atau membuat pengguna baru), serta apakah kredensial mereka valid. Passport mengharapkan callback ini mengembalikan objek pengguna lengkap jika validasi berhasil, atau `null` jika gagal (kegagalan berarti pengguna tidak ditemukan atau, dalam kasus passport-local, password tidak cocok).

Dengan `@nestjs/passport`, Anda mengonfigurasi strategi Passport dengan memperluas class `PassportStrategy`. Anda meneruskan opsi strategi (poin 1 di atas) dengan memanggil `super()` di dalam constructor subclass Anda, secara opsional dengan objek opsi. Anda menyediakan verify callback (poin 2 di atas) dengan mengimplementasikan method `validate()` di dalam subclass Anda.

Kita akan mulai dengan membuat `AuthModule` dan di dalamnya, sebuah `AuthService`:

```bash
$ nest g module auth
$ nest g service auth
```

`AuthService` akan bergantung pada `UsersService` yang mengenkapsulasi operasi pengguna, jadi buat module dan service tersebut sekarang juga:

```bash
$ nest g module users
$ nest g service users
```

Ganti isi bawaan dari berkas-berkas yang dihasilkan tersebut seperti yang ditunjukkan di bawah ini. Dalam aplikasi contoh ini, `UsersService` menyimpan daftar pengguna hard-coded di dalam memori dan mengekspos method `findOne()` yang mencari pengguna berdasarkan username. Dalam aplikasi nyata, di sinilah Anda membangun model pengguna dan lapisan persistensi dengan library pilihan Anda (misalnya, TypeORM, Sequelize, Mongoose).

```typescript
@@filename(users/users.service)
import { Injectable } from '@nestjs/common';

// This should be a real class/interface representing a user entity
export type User = any;

@Injectable()
export class UsersService {
  private readonly users = [
    {
      userId: 1,
      username: 'john',
      password: 'changeme',
    },
    {
      userId: 2,
      username: 'maria',
      password: 'guess',
    },
  ];

  async findOne(username: string): Promise<User | undefined> {
    return this.users.find(user => user.username === username);
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class UsersService {
  constructor() {
    this.users = [
      {
        userId: 1,
        username: 'john',
        password: 'changeme',
      },
      {
        userId: 2,
        username: 'maria',
        password: 'guess',
      },
    ];
  }

  async findOne(username) {
    return this.users.find(user => user.username === username);
  }
}
```

Di dalam `UsersModule`, satu-satunya perubahan yang diperlukan adalah menambahkan `UsersService` ke array `exports` pada decorator `@Module()`, sehingga dapat terlihat di luar module ini (kita akan menggunakannya di `AuthService` sebentar lagi).

```typescript
@@filename(users/users.module)
import { Module } from '@nestjs/common';
import { UsersService } from './users.service.js';

@Module({
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
@@switch
import { Module } from '@nestjs/common';
import { UsersService } from './users.service.js';

@Module({
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

`AuthService` kita mengambil data pengguna dan memverifikasi password-nya. Kita membuat method `validateUser()` untuk tujuan ini. Pada kode di bawah ini, kita menggunakan sintaks object rest untuk menghapus property `password` dari objek pengguna sebelum mengembalikannya. Strategi lokal Passport kita akan memanggil method `validateUser()` sebentar lagi.

```typescript
@@filename(auth/auth.service)
import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class AuthService {
  constructor(private usersService: UsersService) {}

  async validateUser(username: string, pass: string): Promise<any> {
    const user = await this.usersService.findOne(username);
    if (user && user.password === pass) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';

@Injectable()
@Dependencies(UsersService)
export class AuthService {
  constructor(usersService) {
    this.usersService = usersService;
  }

  async validateUser(username, pass) {
    const user = await this.usersService.findOne(username);
    if (user && user.password === pass) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }
}
```

> warning **Peringatan** Dalam aplikasi nyata, jangan pernah menyimpan kata sandi dalam teks biasa (plain text). Sebagai gantinya, gunakan library seperti [bcrypt](https://github.com/kelektiv/node.bcrypt.js#readme) dengan algoritma hash satu arah yang diberi salt. Dengan pendekatan tersebut, Anda hanya menyimpan kata sandi yang sudah di-hash dan membandingkan hash yang tersimpan dengan versi hash dari kata sandi yang **masuk**, sehingga kata sandi pengguna tidak pernah disimpan atau diekspos dalam teks biasa. Agar aplikasi contoh kami tetap sederhana, kami melanggar aturan tersebut dan menggunakan teks biasa. **Jangan lakukan ini di aplikasi nyata Anda.**

Sekarang, perbarui `AuthModule` untuk mengimpor `UsersModule`.

```typescript
@@filename(auth/auth.module)
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersModule } from '../users/users.module.js';

@Module({
  imports: [UsersModule],
  providers: [AuthService],
})
export class AuthModule {}
@@switch
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersModule } from '../users/users.module.js';

@Module({
  imports: [UsersModule],
  providers: [AuthService],
})
export class AuthModule {}
```

#### Mengimplementasikan Passport local

Sekarang kita dapat mengimplementasikan **strategi autentikasi local** Passport kita. Buat sebuah file bernama `local.strategy.ts` di folder `auth` dan tambahkan kode berikut:

```typescript
@@filename(auth/local.strategy)
import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthService) {
    super();
  }

  async validate(username: string, password: string): Promise<any> {
    const user = await this.authService.validateUser(username, password);
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
@@switch
import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException, Dependencies } from '@nestjs/common';
import { AuthService } from './auth.service.js';

@Injectable()
@Dependencies(AuthService)
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(authService) {
    super();
    this.authService = authService;
  }

  async validate(username, password) {
    const user = await this.authService.validateUser(username, password);
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
```

Kita telah mengikuti resep yang dijelaskan sebelumnya untuk semua strategi Passport. Penggunaan passport-local kita tidak memerlukan opsi konfigurasi apa pun, sehingga konstruktor memanggil `super()` tanpa objek opsi.

> info **Petunjuk** Anda dapat meneruskan objek opsi pada pemanggilan `super()` untuk menyesuaikan perilaku strategi Passport. Dalam contoh ini, strategi passport-local secara default mengharapkan property bernama `username` dan `password` di dalam body request. Teruskan objek opsi untuk menentukan nama property yang berbeda, misalnya: `super({{ '{' }} usernameField: 'email' {{ '}' }})`. Lihat [dokumentasi Passport](http://www.passportjs.org/docs/configure/) untuk informasi lebih lanjut.

Kita juga telah mengimplementasikan method `validate()`. Untuk setiap strategi, Passport memanggil fungsi verifikasi (diimplementasikan dengan method `validate()` di `@nestjs/passport`) dengan sekumpulan parameter khusus strategi. Untuk strategi local, Passport mengharapkan method `validate()` dengan tanda tangan berikut: `validate(username: string, password: string): any`.

Sebagian besar pekerjaan validasi dilakukan di `AuthService` kita (dengan bantuan `UsersService` kita), sehingga method ini singkat. Method `validate()` untuk **setiap** strategi Passport mengikuti pola yang serupa, hanya berbeda dalam cara kredensial direpresentasikan. Jika pengguna ditemukan dan kredensial valid, method tersebut mengembalikan pengguna sehingga Passport dapat menyelesaikan tugasnya (misalnya, membuat property `user` pada objek `Request`), dan pipeline penanganan request dapat berlanjut. Jika tidak, ia melempar exception dan membiarkan [lapisan exception](/exception-filters) kita menanganinya.

Biasanya, satu-satunya perbedaan signifikan dalam method `validate()` untuk setiap strategi adalah **bagaimana** Anda menentukan apakah pengguna ada dan valid. Misalnya, dalam strategi JWT, tergantung pada kebutuhan, kita dapat memeriksa apakah `userId` yang dibawa dalam token yang telah didekode cocok dengan catatan di basis data pengguna kita, atau muncul dalam daftar token yang dicabut. Pola subclassing dan pengimplementasian validasi khusus strategi ini konsisten dan dapat diperluas.

Selanjutnya, konfigurasikan `AuthModule` untuk menggunakan fitur Passport yang baru saja kita definisikan. Perbarui `auth.module.ts` agar terlihat seperti ini:

```typescript
@@filename(auth/auth.module)
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { LocalStrategy } from './local.strategy.js';

@Module({
  imports: [UsersModule, PassportModule],
  providers: [AuthService, LocalStrategy],
})
export class AuthModule {}
@@switch
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { LocalStrategy } from './local.strategy.js';

@Module({
  imports: [UsersModule, PassportModule],
  providers: [AuthService, LocalStrategy],
})
export class AuthModule {}
```

#### Guard Bawaan Passport

Bab [Guards](/guards) menjelaskan fungsi utama guard: menentukan apakah sebuah request akan ditangani oleh handler route. Hal itu tetap berlaku, dan kita akan segera menggunakan kemampuan standar tersebut. Namun, module `@nestjs/passport` juga memperkenalkan konsep baru yang mungkin membingungkan pada awalnya, jadi mari kita bahas sekarang. Dari perspektif autentikasi, aplikasi Anda dapat berada di salah satu dari dua keadaan:

1. pengguna/klien **belum** masuk (belum terautentikasi)
2. pengguna/klien **sudah** masuk (sudah terautentikasi)

Pada kasus pertama (pengguna belum masuk), kita perlu menjalankan dua fungsi berbeda:

- Membatasi route yang dapat diakses oleh pengguna yang belum terautentikasi (yaitu menolak akses ke route yang dibatasi). Kita akan menggunakan guard dalam kapasitas yang biasa kita kenal untuk menangani fungsi ini, dengan menempatkan guard pada route yang dilindungi. Guard ini memeriksa keberadaan JWT yang valid, sehingga kita akan membangunnya nanti setelah kita menerbitkan JWT.

- Memulai **langkah autentikasi** itu sendiri ketika pengguna yang sebelumnya belum terautentikasi mencoba masuk. Ini adalah langkah saat kita akan **menerbitkan** JWT kepada pengguna yang valid. Klien perlu mengirim `POST` kredensial username/password untuk memulai autentikasi, sehingga kita akan menyiapkan route `POST /auth/login` untuk menanganinya. Pertanyaan yang tersisa adalah bagaimana cara memanggil strategi passport-local di route tersebut.

Jawabannya adalah jenis guard lain yang sedikit berbeda. Module `@nestjs/passport` menyediakan guard bawaan yang memanggil strategi Passport dan memulai langkah-langkah yang dijelaskan di atas (mengambil kredensial, menjalankan fungsi verifikasi, membuat property `user`, dll.).

Kasus kedua (pengguna yang sudah masuk) mengandalkan jenis guard standar yang dibahas di atas untuk mengizinkan akses ke route yang dilindungi.

<app-banner-courses-auth></app-banner-courses-auth>

#### Route login

Dengan strategi yang sudah terpasang, kita sekarang dapat mengimplementasikan route `/auth/login` sederhana dan menerapkan guard bawaan untuk memulai alur passport-local.

Buka file `app.controller.ts` dan ganti isinya dengan kode berikut:

```typescript
@@filename(app.controller)
import { Controller, Request, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Controller()
export class AppController {
  @UseGuards(AuthGuard('local'))
  @Post('auth/login')
  async login(@Request() req: any) {
    return req.user;
  }
}
@@switch
import { Controller, Bind, Request, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Controller()
export class AppController {
  @UseGuards(AuthGuard('local'))
  @Post('auth/login')
  @Bind(Request())
  async login(req) {
    return req.user;
  }
}
```

`AuthGuard('local')` membuat sebuah guard yang memanggil strategi Passport yang terdaftar dengan nama `'local'`. Saat kita memperluas strategi passport-local, `@nestjs/passport` mendaftarkan `LocalStrategy` kita ke Passport dengan nama default tersebut, yang berasal dari package `passport-local`. Nama tersebut memberi tahu guard strategi mana yang harus dipanggil ketika aplikasi memiliki beberapa strategi Passport. Sejauh ini kita baru memiliki satu strategi, tetapi kita akan menambahkan strategi kedua sebentar lagi.

Untuk menguji route tersebut, untuk sementara kita akan membuat `/auth/login` mengembalikan data pengguna. Ini juga mendemonstrasikan fitur lain: guard mengambil nilai yang dikembalikan dari method `validate()` dan menetapkannya ke objek `Request` sebagai `req.user`. Nanti, kita akan menggantinya dengan kode yang membuat dan mengembalikan JWT.

Karena ini adalah route API, kita akan mengujinya menggunakan tool baris perintah [cURL](https://curl.se/) yang tersedia secara luas. Anda dapat menguji dengan salah satu objek `user` yang di-hard-code di `UsersService`.

```bash
$ # POST to /auth/login
$ curl -X POST http://localhost:3000/auth/login -d '{"username": "john", "password": "changeme"}' -H "Content-Type: application/json"
$ # result -> {"userId":1,"username":"john"}
```

Meskipun cara ini berfungsi, meneruskan nama strategi secara langsung ke `AuthGuard()` memperkenalkan magic string di dalam basis kode. Sebagai gantinya, kami menyarankan Anda membuat class Anda sendiri, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(auth/local-auth.guard)
import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class LocalAuthGuard extends AuthGuard('local') {}
```

Sekarang, perbarui handler route `/auth/login` untuk menggunakan `LocalAuthGuard` sebagai gantinya:

```typescript
@UseGuards(LocalAuthGuard)
@Post('auth/login')
async login(@Request() req: any) {
  return req.user;
}
```

#### Route logout

Untuk keluar (log out), Anda dapat membuat route tambahan yang memanggil `req.logout()` untuk membersihkan sesi pengguna. Pendekatan ini umum untuk autentikasi berbasis sesi, tetapi tidak berlaku untuk JWT. Pendekatan ini memerlukan dukungan sesi Passport (`express-session` bersama dengan middleware `passport.initialize()` dan `passport.session()`), yang tidak disiapkan dalam resep ini. Sejak Passport 0.6, `req.logout()` bersifat async dan memerlukan callback, jadi bungkus dalam promise:

```typescript
@UseGuards(LocalAuthGuard)
@Post('auth/logout')
async logout(@Request() req: any) {
  await new Promise<void>((resolve, reject) =>
    req.logout((err: any) => (err ? reject(err) : resolve())),
  );
}
```

#### Fungsionalitas JWT

Kita siap melanjutkan ke bagian JWT dari sistem autentikasi kita. Mari kita tinjau dan perjelas kebutuhan kita:

- Izinkan pengguna melakukan autentikasi dengan username/password, dengan mengembalikan JWT untuk digunakan dalam pemanggilan berikutnya ke endpoint API yang dilindungi. Kita sudah berada di jalur yang tepat untuk memenuhi kebutuhan ini. Untuk menyelesaikannya, kita perlu menulis kode yang menerbitkan JWT.
- Buat route API yang dilindungi berdasarkan keberadaan JWT yang valid sebagai bearer token.

Instal beberapa package tambahan untuk mendukung kebutuhan JWT:

```bash
$ npm install --save @nestjs/jwt passport-jwt
$ npm install --save-dev @types/passport-jwt
```

Package [`@nestjs/jwt`](https://github.com/nestjs/jwt) adalah package utilitas yang membantu manipulasi JWT. Package `passport-jwt` adalah package Passport yang mengimplementasikan strategi JWT, dan `@types/passport-jwt` menyediakan definisi tipe TypeScript-nya.

Mari kita lihat lebih dekat bagaimana request `POST /auth/login` ditangani. Kita telah mendekorasi route tersebut dengan `LocalAuthGuard`, yang memanggil strategi passport-local. Ini berarti bahwa:

1. Handler route **hanya akan dipanggil jika pengguna telah divalidasi**
2. Parameter `req` akan berisi property `user` (diisi oleh Passport selama alur autentikasi passport-local)

Dengan mempertimbangkan hal ini, kita sekarang dapat menghasilkan JWT yang sebenarnya dan mengembalikannya dari route ini. Agar service kita tetap termodularisasi dengan rapi, kita akan menghasilkan JWT di `AuthService`. Buka file `auth.service.ts` di folder `auth`, inject `JwtService`, dan tambahkan method `login()`, seperti yang ditunjukkan:

```typescript
@@filename(auth/auth.service)
import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService
  ) {}

  async validateUser(username: string, pass: string): Promise<any> {
    const user = await this.usersService.findOne(username);
    if (user && user.password === pass) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }

  async login(user: any) {
    const payload = { username: user.username, sub: user.userId };
    return {
      access_token: this.jwtService.sign(payload),
    };
  }
}

@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import { JwtService } from '@nestjs/jwt';

@Dependencies(UsersService, JwtService)
@Injectable()
export class AuthService {
  constructor(usersService, jwtService) {
    this.usersService = usersService;
    this.jwtService = jwtService;
  }

  async validateUser(username, pass) {
    const user = await this.usersService.findOne(username);
    if (user && user.password === pass) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }

  async login(user) {
    const payload = { username: user.username, sub: user.userId };
    return {
      access_token: this.jwtService.sign(payload),
    };
  }
}
```

`JwtService` dari `@nestjs/jwt` menyediakan method `sign()` yang menghasilkan JWT kita dari sebagian property objek `user`. Kita mengembalikan token sebagai objek sederhana dengan satu property `access_token`. Kita menggunakan klaim `sub` untuk menyimpan nilai `userId` kita, agar konsisten dengan standar JWT.

Selanjutnya, perbarui `AuthModule` untuk mengimpor dependensi baru dan mengonfigurasi `JwtModule`.

Pertama, buat `constants.ts` di folder `auth` dan tambahkan kode berikut:

```typescript
@@filename(auth/constants)
export const jwtConstants = {
  secret: 'DO NOT USE THIS VALUE. INSTEAD, CREATE A COMPLEX SECRET AND KEEP IT SAFE OUTSIDE OF THE SOURCE CODE.',
};
@@switch
export const jwtConstants = {
  secret: 'DO NOT USE THIS VALUE. INSTEAD, CREATE A COMPLEX SECRET AND KEEP IT SAFE OUTSIDE OF THE SOURCE CODE.',
};
```

Kita akan menggunakan ini untuk berbagi kunci kita antara langkah penandatanganan (signing) dan verifikasi JWT.

> warning **Peringatan** **Jangan ekspos kunci ini secara publik**. Kami melakukannya di sini agar jelas apa yang dilakukan kode, tetapi dalam sistem produksi **Anda harus melindungi kunci ini** menggunakan langkah-langkah yang sesuai, seperti secrets vault, variabel lingkungan, atau layanan konfigurasi.

Sekarang, buka `auth.module.ts` di folder `auth` dan perbarui agar terlihat seperti ini:

```typescript
@@filename(auth/auth.module)
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LocalStrategy } from './local.strategy.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from './constants.js';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.register({
      secret: jwtConstants.secret,
      signOptions: { expiresIn: '60s' },
    }),
  ],
  providers: [AuthService, LocalStrategy],
  exports: [AuthService],
})
export class AuthModule {}
@@switch
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LocalStrategy } from './local.strategy.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from './constants.js';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.register({
      secret: jwtConstants.secret,
      signOptions: { expiresIn: '60s' },
    }),
  ],
  providers: [AuthService, LocalStrategy],
  exports: [AuthService],
})
export class AuthModule {}
```

Kita mengonfigurasi `JwtModule` menggunakan `register()`, dengan meneruskan objek konfigurasi. Lihat [README `@nestjs/jwt`](https://github.com/nestjs/jwt/blob/master/README.md) untuk informasi lebih lanjut tentang `JwtModule` Nest, dan [dokumentasi penggunaan `jsonwebtoken`](https://github.com/auth0/node-jsonwebtoken#usage) untuk detail mengenai opsi konfigurasi yang tersedia.

Sekarang kita dapat memperbarui route `/auth/login` untuk mengembalikan JWT.

```typescript
@@filename(app.controller)
import { Controller, Request, Post, UseGuards } from '@nestjs/common';
import { LocalAuthGuard } from './auth/local-auth.guard.js';
import { AuthService } from './auth/auth.service.js';

@Controller()
export class AppController {
  constructor(private authService: AuthService) {}

  @UseGuards(LocalAuthGuard)
  @Post('auth/login')
  async login(@Request() req: any) {
    return this.authService.login(req.user);
  }
}
@@switch
import { Controller, Dependencies, Bind, Request, Post, UseGuards } from '@nestjs/common';
import { LocalAuthGuard } from './auth/local-auth.guard.js';
import { AuthService } from './auth/auth.service.js';

@Dependencies(AuthService)
@Controller()
export class AppController {
  constructor(authService) {
    this.authService = authService;
  }

  @UseGuards(LocalAuthGuard)
  @Post('auth/login')
  @Bind(Request())
  async login(req) {
    return this.authService.login(req.user);
  }
}
```

Uji kembali route tersebut menggunakan cURL. Anda dapat menggunakan salah satu objek `user` yang di-hard-code di `UsersService`.

```bash
$ # POST to /auth/login
$ curl -X POST http://localhost:3000/auth/login -d '{"username": "john", "password": "changeme"}' -H "Content-Type: application/json"
$ # result -> {"access_token":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."}
$ # Note: above JWT truncated
```

#### Mengimplementasikan Passport JWT

Sekarang kita dapat menangani kebutuhan terakhir kita: melindungi endpoint dengan mewajibkan JWT yang valid pada request. Passport juga membantu di sini, dengan strategi [passport-jwt](https://github.com/mikenicholson/passport-jwt) untuk mengamankan endpoint RESTful dengan JSON Web Tokens. Mulailah dengan membuat file bernama `jwt.strategy.ts` di dalam folder `auth` dan tambahkan kode berikut:

```typescript
@@filename(auth/jwt.strategy)
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable } from '@nestjs/common';
import { jwtConstants } from './constants.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtConstants.secret,
    });
  }

  async validate(payload: any) {
    return { userId: payload.sub, username: payload.username };
  }
}
@@switch
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable } from '@nestjs/common';
import { jwtConstants } from './constants.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtConstants.secret,
    });
  }

  async validate(payload) {
    return { userId: payload.sub, username: payload.username };
  }
}
```

Dengan `JwtStrategy` kita, kita telah mengikuti resep yang sama seperti yang dijelaskan sebelumnya untuk semua strategi Passport. Strategi ini memerlukan beberapa inisialisasi, sehingga kita meneruskan sebuah objek opsi pada pemanggilan `super()`. Lihat [opsi strategi passport-jwt](https://github.com/mikenicholson/passport-jwt#configure-strategy) untuk daftar lengkapnya. Dalam kasus kita, opsi-opsi tersebut adalah:

- `jwtFromRequest`: menyediakan method untuk mengekstrak JWT dari `Request`. Kita menggunakan pendekatan standar dengan menyertakan bearer token di header `Authorization` pada request API kita. Lihat [mengekstrak JWT dari request](https://github.com/mikenicholson/passport-jwt#extracting-the-jwt-from-the-request) untuk opsi lainnya.
- `ignoreExpiration`: agar eksplisit, kita menetapkan nilai default `false`, yang mendelegasikan tanggung jawab memastikan bahwa JWT belum kedaluwarsa ke module Passport. Jika route kita menerima JWT yang kedaluwarsa, request akan ditolak dengan response `401 Unauthorized`.
- `secretOrKey`: kita menggunakan opsi praktis dengan menyediakan secret simetris untuk menandatangani token. Opsi lain, seperti public key berformat PEM, mungkin lebih sesuai untuk aplikasi produksi (lihat [opsi strategi passport-jwt](https://github.com/mikenicholson/passport-jwt#configure-strategy) untuk informasi lebih lanjut). Bagaimanapun juga, seperti yang diperingatkan sebelumnya, **jangan mengekspos secret ini secara publik**.

Method `validate()` perlu dibahas sedikit lebih lanjut. Untuk strategi JWT, Passport pertama-tama memverifikasi tanda tangan JWT dan mendekode JSON-nya. Kemudian Passport memanggil method `validate()` kita, dengan meneruskan JSON yang telah didekode sebagai satu-satunya parameter. Berdasarkan cara kerja penandatanganan JWT, **kita dijamin menerima token yang valid** yang sebelumnya telah kita tandatangani dan terbitkan kepada pengguna yang valid.

Akibatnya, callback `validate()` kita menjadi sangat sederhana: ia mengembalikan objek yang berisi property `userId` dan `username`. Ingatlah bahwa nilai yang dikembalikan dari `validate()` akan menjadi property `user` dari objek `Request`.

Anda juga dapat mengembalikan sebuah array, di mana nilai pertama menjadi objek `user` dan nilai kedua menjadi objek `authInfo` (`req.authInfo`).

Pendekatan ini juga memberikan ruang ('hook', katakanlah demikian) untuk menyuntikkan logika bisnis lain ke dalam proses tersebut. Misalnya, kita dapat melakukan pencarian database di dalam method `validate()` kita untuk mengekstrak informasi lebih lanjut tentang pengguna, sehingga menghasilkan objek `user` yang lebih lengkap yang tersedia di `Request` kita. Ini juga merupakan tempat di mana kita dapat memutuskan untuk melakukan validasi token lebih lanjut, seperti mencari `userId` di dalam daftar token yang dicabut, sehingga memungkinkan kita melakukan pencabutan token. Model yang kita implementasikan di sini dalam contoh kode kita adalah model "stateless JWT" yang cepat, di mana setiap panggilan API langsung diotorisasi berdasarkan keberadaan JWT yang valid, dan sedikit informasi tentang pengirim request (`userId` dan `username`-nya) tersedia di pipeline Request kita.

Tambahkan `JwtStrategy` yang baru sebagai provider di dalam `AuthModule`:

```typescript
@@filename(auth/auth.module)
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LocalStrategy } from './local.strategy.js';
import { JwtStrategy } from './jwt.strategy.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from './constants.js';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.register({
      secret: jwtConstants.secret,
      signOptions: { expiresIn: '60s' },
    }),
  ],
  providers: [AuthService, LocalStrategy, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
@@switch
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LocalStrategy } from './local.strategy.js';
import { JwtStrategy } from './jwt.strategy.js';
import { UsersModule } from '../users/users.module.js';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from './constants.js';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.register({
      secret: jwtConstants.secret,
      signOptions: { expiresIn: '60s' },
    }),
  ],
  providers: [AuthService, LocalStrategy, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
```

Dengan mengimpor secret yang sama yang digunakan saat kita menandatangani JWT, kita memastikan bahwa fase **verifikasi** yang dilakukan oleh Passport dan fase **penandatanganan** yang dilakukan di `AuthService` kita menggunakan secret yang sama.

Terakhir, kita mendefinisikan class `JwtAuthGuard` yang memperluas `AuthGuard` bawaan:

```typescript
@@filename(auth/jwt-auth.guard)
import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}
```

#### Mengimplementasikan route terproteksi dan guard strategi JWT

Sekarang kita dapat mengimplementasikan route terproteksi beserta guard yang terkait.

Buka file `app.controller.ts` dan perbarui seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(app.controller)
import { Controller, Get, Request, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { LocalAuthGuard } from './auth/local-auth.guard.js';
import { AuthService } from './auth/auth.service.js';

@Controller()
export class AppController {
  constructor(private authService: AuthService) {}

  @UseGuards(LocalAuthGuard)
  @Post('auth/login')
  async login(@Request() req: any) {
    return this.authService.login(req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  getProfile(@Request() req: any) {
    return req.user;
  }
}
@@switch
import { Controller, Dependencies, Bind, Get, Request, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { LocalAuthGuard } from './auth/local-auth.guard.js';
import { AuthService } from './auth/auth.service.js';

@Dependencies(AuthService)
@Controller()
export class AppController {
  constructor(authService) {
    this.authService = authService;
  }

  @UseGuards(LocalAuthGuard)
  @Post('auth/login')
  @Bind(Request())
  async login(req) {
    return this.authService.login(req.user);
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  @Bind(Request())
  getProfile(req) {
    return req.user;
  }
}
```

Sekali lagi, kita menerapkan sebuah `AuthGuard`, kali ini guard yang memanggil strategi yang terdaftar di bawah nama default passport-jwt, yaitu `jwt`. Ketika route `GET /profile` kita diakses, guard akan memanggil strategi passport-jwt yang telah kita konfigurasi secara kustom, memvalidasi JWT, dan menetapkan property `user` ke objek `Request`.

Pastikan aplikasi sedang berjalan, lalu uji route-route tersebut menggunakan cURL.

```bash
$ # GET /profile
$ curl http://localhost:3000/profile
$ # result -> {"message":"Unauthorized","statusCode":401}

$ # POST /auth/login
$ curl -X POST http://localhost:3000/auth/login -d '{"username": "john", "password": "changeme"}' -H "Content-Type: application/json"
$ # result -> {"access_token":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2Vybm... }

$ # GET /profile using access_token returned from previous step as bearer code
$ curl http://localhost:3000/profile -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2Vybm..."
$ # result -> {"userId":1,"username":"john"}
```

Di dalam `AuthModule`, kita mengonfigurasi JWT agar kedaluwarsa setelah 60 detik. Ini kemungkinan terlalu singkat untuk aplikasi nyata, dan detail tentang kedaluwarsa serta refresh token berada di luar cakupan artikel ini. Kita memilihnya untuk mendemonstrasikan kualitas penting dari JWT dan strategi passport-jwt: jika Anda menunggu 60 detik setelah melakukan autentikasi sebelum mengirim request `GET /profile`, Anda akan menerima response `401 Unauthorized`. Passport memeriksa waktu kedaluwarsa JWT secara otomatis, sehingga aplikasi Anda tidak perlu melakukannya.

Ini melengkapi implementasi autentikasi JWT kita. Klien JavaScript (seperti aplikasi Angular, React, atau Vue) dan klien lainnya kini dapat melakukan autentikasi serta berkomunikasi secara aman dengan server API kita.

#### Memperluas guard

Dalam sebagian besar kasus, menggunakan class `AuthGuard` yang disediakan sudah cukup. Namun, Anda mungkin ingin memperluas penanganan error default atau logika autentikasi. Untuk melakukannya, perluas class bawaan tersebut dan override method-method-nya di dalam subclass.

```typescript
import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    // Add your custom authentication logic here
    // for example, call super.logIn(request) to establish a session.
    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any) {
    // You can throw an exception based on either "info" or "err" arguments
    if (err || !user) {
      throw err || new UnauthorizedException();
    }
    return user;
  }
}
```

Selain memperluas penanganan error default dan logika autentikasi, Anda dapat membuat autentikasi melalui rangkaian strategi. Strategi pertama yang berhasil, melakukan redirect, atau mengalami error akan menghentikan rangkaian tersebut. Kegagalan autentikasi akan berlanjut melalui setiap strategi secara berurutan, dan autentikasi hanya gagal jika semua strategi gagal.

```typescript
export class JwtAuthGuard extends AuthGuard(['strategy_jwt_1', 'strategy_jwt_2', '...']) { ... }
```

#### Mengaktifkan autentikasi secara global

Jika sebagian besar endpoint Anda seharusnya dilindungi secara default, Anda dapat mendaftarkan guard autentikasi sebagai [global guard](/guards#mengikat-guard). Alih-alih menggunakan decorator `@UseGuards()` pada setiap controller, Anda kemudian menandai route yang seharusnya bersifat publik.

Pertama, daftarkan `JwtAuthGuard` sebagai global guard menggunakan konstruksi berikut (di module mana pun):

```typescript
providers: [
  {
    provide: APP_GUARD,
    useClass: JwtAuthGuard,
  },
],
```

Dengan konfigurasi ini, Nest akan secara otomatis mengikat `JwtAuthGuard` ke semua endpoint.

Selanjutnya, sediakan mekanisme untuk mendeklarasikan route sebagai publik. Untuk ini, buat decorator kustom menggunakan fungsi factory decorator `SetMetadata`.

```typescript
import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
```

File di atas mengekspor dua konstanta: kunci metadata kita, bernama `IS_PUBLIC_KEY`, dan decorator baru itu sendiri, bernama `Public` (Anda dapat menamainya `SkipAuth`, `AllowAnon`, atau apa pun yang sesuai dengan proyek Anda).

Dengan decorator kustom `@Public()` yang sudah siap, Anda dapat menggunakannya untuk mendekorasi method apa pun, sebagai berikut:

```typescript
@Public()
@Get()
findAll() {
  return [];
}
```

Terakhir, `JwtAuthGuard` perlu mengembalikan `true` ketika metadata `"isPublic"` ditemukan. Untuk ini, gunakan class `Reflector` (lihat [menyatukan semuanya](/guards#menggabungkan-semuanya) di bab Guards).

```typescript
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    return super.canActivate(context);
  }
}
```

#### Strategi request-scoped

API Passport didasarkan pada pendaftaran strategi dengan instance global dari library tersebut. Oleh karena itu, strategi tidak dirancang untuk memiliki opsi yang bergantung pada request atau diinstansiasi secara dinamis per request (lihat [injection scopes](/fundamentals/injection-scopes) untuk mempelajari lebih lanjut tentang provider request-scoped). Jika Anda mengonfigurasi strategi Anda menjadi request-scoped, Nest tidak akan pernah menginstansiasinya, karena tidak terikat pada route tertentu mana pun, dan tidak ada cara untuk menentukan strategi "request-scoped" mana yang harus dijalankan untuk request tertentu.

Namun, Anda dapat me-resolve provider request-scoped secara dinamis di dalam strategi. Untuk ini, gunakan fitur [module reference](/fundamentals/module-ref).

Pertama, buka file `local.strategy.ts` dan suntikkan `ModuleRef` dengan cara biasa:

```typescript
constructor(private moduleRef: ModuleRef) {
  super({
    passReqToCallback: true,
  });
}
```

> info **Petunjuk** Class `ModuleRef` diimpor dari package `@nestjs/core`.

Pastikan untuk menetapkan property konfigurasi `passReqToCallback` ke `true`, seperti yang ditunjukkan di atas.

Pada langkah berikutnya, instance request digunakan untuk mendapatkan context identifier saat ini, alih-alih membuat yang baru (lihat [mendapatkan sub-tree saat ini](/fundamentals/module-ref#getting-current-sub-tree) untuk mempelajari lebih lanjut tentang konteks request).

Sekarang, di dalam method `validate()` pada class `LocalStrategy`, gunakan method `getByRequest()` dari class `ContextIdFactory` untuk membuat context id berdasarkan objek request, dan teruskan ini ke pemanggilan `resolve()`:

```typescript
async validate(
  request: Request,
  username: string,
  password: string,
) {
  const contextId = ContextIdFactory.getByRequest(request);
  // "AuthService" is a request-scoped provider
  const authService = await this.moduleRef.resolve(AuthService, contextId);
  ...
}
```

Pada contoh di atas, method `resolve()` secara asinkron mengembalikan instance request-scoped dari provider `AuthService` (dengan asumsi bahwa `AuthService` ditandai sebagai provider request-scoped).

#### Menyesuaikan Passport

Untuk menyesuaikan cara guard memanggil Passport, teruskan opsi ke method `PassportModule.register()`. Selain `defaultStrategy` dan `property`, yang digunakan oleh `@nestjs/passport` itu sendiri, opsi-opsi ini diteruskan ke pemanggilan `authenticate()` milik Passport, sehingga opsi yang tersedia bergantung pada strategi yang diimplementasikan. Misalnya:

```typescript
PassportModule.register({ session: true });
```

Anda juga dapat mengonfigurasi strategi dengan meneruskan objek opsi ke `super()` di dalam konstruktornya. Misalnya, untuk strategi lokal:

```typescript
constructor(private authService: AuthService) {
  super({
    usernameField: 'email',
    passwordField: 'password',
  });
}
```

Lihat [situs web resmi Passport](http://www.passportjs.org/docs/oauth/) untuk nama-nama property yang tersedia.

#### Strategi bernama

Saat mengimplementasikan strategi, Anda dapat memberinya nama dengan meneruskan argumen kedua ke fungsi `PassportStrategy()`. Jika tidak, setiap strategi menggunakan nama default-nya (misalnya, `'jwt'` untuk strategi JWT):

```typescript
export class JwtStrategy extends PassportStrategy(Strategy, 'myjwt')
```

Anda kemudian merujuknya dengan decorator seperti `@UseGuards(AuthGuard('myjwt'))`.

#### GraphQL

Untuk menggunakan `AuthGuard` dengan [GraphQL](/graphql/quick-start), perluas class `AuthGuard` bawaan dan override method `getRequest()`.

```typescript
@Injectable()
export class GqlAuthGuard extends AuthGuard('jwt') {
  getRequest(context: ExecutionContext) {
    const ctx = GqlExecutionContext.create(context);
    return ctx.getContext().req;
  }
}
```

Untuk mendapatkan pengguna yang saat ini terautentikasi di dalam resolver GraphQL Anda, definisikan decorator `@CurrentUser()`:

```typescript
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

export const CurrentUser = createParamDecorator(
  (data: unknown, context: ExecutionContext) => {
    const ctx = GqlExecutionContext.create(context);
    return ctx.getContext().req.user;
  },
);
```

Untuk menggunakan decorator tersebut di dalam resolver Anda, sertakan sebagai parameter pada query atau mutation Anda:

```typescript
@Query(() => User)
@UseGuards(GqlAuthGuard)
whoAmI(@CurrentUser() user: User) {
  return this.usersService.findById(user.id);
}
```

Untuk strategi passport-local, Anda juga perlu menambahkan argumen konteks GraphQL ke body request agar Passport dapat mengaksesnya untuk validasi. Jika tidak, Anda akan mendapatkan error `Unauthorized`.

```typescript
@Injectable()
export class GqlLocalAuthGuard extends AuthGuard('local') {
  getRequest(context: ExecutionContext) {
    const gqlExecutionContext = GqlExecutionContext.create(context);
    const gqlContext = gqlExecutionContext.getContext();
    const gqlArgs = gqlExecutionContext.getArgs();

    gqlContext.req.body = { ...gqlContext.req.body, ...gqlArgs };
    return gqlContext.req;
  }
}
```
