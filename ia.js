// Servicio externo de IA (Google Gemini vía Google AI Studio) con respaldo entre modelos gratuitos.
// Si no hay clave configurada, lanza NO_KEY y la app responde en "modo local".
async function consultarIA(messages) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const e = new Error('Sin clave de IA');
    e.code = 'NO_KEY';
    throw e;
  }


  const principal = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const modelos = [...new Set([principal, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'])];


  let ultimoError;


  for (const model of modelos) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.4,
        }),
        signal: AbortSignal.timeout(15000),
      });


      if (r.ok) {
        const data = await r.json();
        return data.choices[0].message.content.trim();
      }


      const detalle = await r.text().catch(() => '');
      console.error(`Error Gemini (${model}):`, r.status, detalle);
      ultimoError = new Error('El servicio de IA respondió con error ' + r.status);


      // Si es clave inválida o petición mala (400/401/403), no reintenta
      if (![429, 500, 502, 503, 504].includes(r.status)) {
        ultimoError.noRetry = true;
        throw ultimoError;
      }
    } catch (err) {
      if (err.noRetry) throw err;
      ultimoError = err;
      console.warn(`Reintentando con otro modelo tras fallo en ${model}:`, err.message);
    }
  }


  throw ultimoError;
}


module.exports = { consultarIA };
