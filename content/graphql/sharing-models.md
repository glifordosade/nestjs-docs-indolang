### Berbagi model

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Salah satu keuntungan terbesar menggunakan TypeScript untuk backend proyek Anda adalah kemampuan untuk menggunakan kembali model yang sama di aplikasi frontend berbasis TypeScript melalui package TypeScript bersama.

Namun, model yang dibuat dengan pendekatan code first banyak diberi anotasi dengan decorator terkait GraphQL. Decorator tersebut tidak relevan di frontend dan menurunkan performanya.

#### Menggunakan model shim

Untuk mengatasi masalah ini, Nest menyediakan sebuah "shim" yang mengganti decorator asli dengan kode inert. Package `@nestjs/graphql` mengekspos shim tersebut melalui kondisi ekspor `browser`, sehingga bundler yang me-resolve kondisi tersebut untuk build browser (misalnya, webpack dengan target `web`) akan mengambilnya secara otomatis.

Jika bundler Anda tidak me-resolve kondisi `browser`, konfigurasikan sebuah alias antara package `@nestjs/graphql` dan shim tersebut. Misalnya, dengan webpack:

```typescript
resolve: { // see: https://webpack.js.org/configuration/resolve/
  alias: {
      "@nestjs/graphql": path.resolve(__dirname, "../node_modules/@nestjs/graphql/dist/extra/graphql-model-shim")
  }
}
```

> info **Petunjuk** Package [TypeORM](/data/typeorm) menyediakan [model shim](https://github.com/typeorm/typeorm/blob/master/packages/typeorm/extra/typeorm-model-shim.js) yang serupa.
