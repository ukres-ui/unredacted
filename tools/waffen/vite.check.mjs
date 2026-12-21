// Nur die Waffen-Dateien bündeln (prüft Importe und Syntax, ohne fremde Baustellen)
export default { root: process.cwd(), logLevel: 'warn', build: { write: false, minify: false, lib: { entry: 'src/weapons/WeaponManager.js', formats: ['es'], fileName: 'w' } } };
