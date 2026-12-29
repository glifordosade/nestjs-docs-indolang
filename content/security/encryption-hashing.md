### Enkripsi dan Hashing

**Enkripsi** adalah proses penyandian informasi. Proses ini mengubah representasi asli informasi, yang dikenal sebagai plaintext, menjadi bentuk alternatif yang dikenal sebagai ciphertext. Idealnya, hanya pihak yang berwenang yang dapat mendekripsi ciphertext kembali menjadi plaintext dan mengakses informasi aslinya. Enkripsi itu sendiri tidak mencegah gangguan, tetapi menyembunyikan konten yang dapat dipahami dari calon penyadap. Enkripsi adalah fungsi dua arah: apa yang dienkripsi dapat didekripsi dengan kunci yang tepat.

**Hashing** adalah proses mengubah kunci tertentu menjadi nilai lain. Fungsi hash menghasilkan nilai baru menurut algoritma matematika. Setelah suatu nilai di-hash, seharusnya tidak mungkin untuk kembali dari output ke input.

#### Enkripsi

Node.js menyediakan [module crypto](https://nodejs.org/api/crypto.html) bawaan yang dapat Anda gunakan untuk mengenkripsi dan mendekripsi string, angka, buffer, stream, dan lainnya. Nest tidak menyediakan package tambahan di atas module ini, untuk menghindari penambahan abstraksi yang tidak perlu.

Sebagai contoh, mari gunakan algoritma AES (Advanced Encryption Standard) `'aes-256-ctr'`, yang menggunakan mode enkripsi CTR.

```typescript
import { createCipheriv, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const iv = randomBytes(16);
const password = 'Password used to generate key';

// The key length is dependent on the algorithm.
// In this case for aes256, it is 32 bytes.
const key = (await promisify(scrypt)(password, 'salt', 32)) as Buffer;
const cipher = createCipheriv('aes-256-ctr', key, iv);

const textToEncrypt = 'Nest';
const encryptedText = Buffer.concat([
  cipher.update(textToEncrypt),
  cipher.final(),
]);
```

Untuk mendekripsi nilai `encryptedText`:

```typescript
import { createDecipheriv } from 'node:crypto';

const decipher = createDecipheriv('aes-256-ctr', key, iv);
const decryptedText = Buffer.concat([
  decipher.update(encryptedText),
  decipher.final(),
]);
```

#### Hashing

Untuk melakukan hash kata sandi, gunakan `PasswordHasher` dari [`@nestjs/authentication`](/security/authentication). Ini melakukan hash dengan scrypt dari `node:crypto`, pada parameter yang direkomendasikan OWASP (N=2^17, r=8, p=1: sekitar 128 MiB memori per hash), di thread pool libuv, sehingga tidak memblokir event loop dan tidak memerlukan dependensi native. scrypt bersifat memory-hard, yang membuat penebakan kata sandi di GPU jauh lebih mahal dibandingkan dengan bcrypt.

Ketika aplikasi Anda mengimpor `AuthenticationModule`, `PasswordHasher` adalah sebuah provider, jadi inject di tempat Anda menyimpan dan memeriksa kata sandi:

```typescript
import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';

@Injectable()
export class CredentialsService {
  constructor(private readonly passwordHasher: PasswordHasher) {}

  async hashPassword(password: string) {
    return this.passwordHasher.hash(password);
  }

  async checkPassword(password: string, storedHash: string | undefined) {
    return this.passwordHasher.verify(password, storedHash);
  }
}
```

- `hash()` mengembalikan string yang mendeskripsikan dirinya sendiri, seperti `$scrypt$ln=17,r=8,p=1$<salt>$<hash>`: parameter dan salt acak disimpan bersama hash, sehingga tidak ada hal lain yang perlu disimpan.
- `verify()` membandingkan dalam waktu konstan. Teruskan `undefined` untuk pengguna yang tidak dikenal: method ini memeriksa dummy hash sebagai gantinya, sehingga waktu response tidak mengungkapkan akun mana yang ada.
- Kata sandi dinormalisasi Unicode (NFKC) sebelum di-hash, sehingga kata sandi yang sama yang diketik di keyboard berbeda tetap terverifikasi.
- `hash()` menolak kata sandi kosong dan yang lebih dari 4 KiB dengan `RangeError`, dan `verify()` menjawab `false` untuk itu tanpa melakukan hash. Aturan lainnya, seperti panjang minimum, harus Anda periksa terlebih dahulu.
- `needsRehash()` memberi tahu Anda bahwa hash yang tersimpan dibuat dengan parameter yang lebih lemah daripada parameter saat ini. Periksa setelah `verify()` berhasil, dan simpan hash baru selagi Anda memiliki plaintext:

```typescript
if (this.passwordHasher.needsRehash(storedHash)) {
  await this.usersRepository.updatePasswordHash(user.id, await this.passwordHasher.hash(password));
}
```

Biaya komputasi berasal dari opsi `password` pada module: atur `logN`-nya ke 18 untuk menggandakannya. Ini memiliki batas maksimum memori 1 GiB dan 16 kali kerja default per hash, sehingga dengan `r` default yaitu 8, `logN` berhenti di 20; parameter di luar itu akan melempar error saat hasher dibuat, dan hash tersimpan yang dibuat dengannya tidak akan pernah terverifikasi. Di luar module, buat sendiri dengan `new PasswordHasher()`. Dalam pengujian, instance yang lebih ringan membuat rangkaian pengujian tetap cepat, dengan `logN` diatur ke 10.

> info **Petunjuk** Jika Anda lebih memilih menggunakan argon2 atau bcrypt, package [argon2](https://www.npmjs.com/package/argon2) dan [bcrypt](https://www.npmjs.com/package/bcrypt) berfungsi dengan Nest sebagaimana adanya: panggil fungsi `hash()` dan `verify()` (argon2) atau `compare()` (bcrypt) dari provider Anda sendiri. Keduanya adalah module native, dan bcrypt hanya membaca 72 byte pertama dari sebuah kata sandi.
