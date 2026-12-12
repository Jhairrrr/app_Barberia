require('dotenv').config();
const { crearApp } = require('./app');

const PORT = process.env.PORT || 3000;

crearApp()
  .then((app) => {
    app.listen(PORT, () => {
      console.log(`Barbería lista en http://localhost:${PORT}`);
      console.log(`Base de datos activa: ${app.locals.db.tipo.toUpperCase()}`);
      console.log(process.env.OPENAI_API_KEY ? 'IA: OpenAI activa' : 'IA: modo local (sin OPENAI_API_KEY)');
    });
  })
  .catch((err) => {
    console.error('No se pudo iniciar el servidor:', err.message);
    if (err.code === 'ECONNREFUSED') {
      console.error('Verifica que MySQL esté iniciado en el panel de XAMPP (puerto 3306).');
    }
    process.exit(1);
  });
