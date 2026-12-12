// Servicio externo de IA (OpenAI). Si no hay clave configurada, lanza NO_KEY
// y la app responde en "modo local" para que la beta funcione igual.
async function consultarIA(messages) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) { const e = new Error('Sin clave de IA'); e.code = 'NO_KEY'; throw e; }

  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages,
      temperature: 0.4,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error('El servicio de IA respondió con error ' + r.status);
  const data = await r.json();
  return data.choices[0].message.content.trim();
}

module.exports = { consultarIA };
