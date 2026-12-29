export async function calcularRotaAutomaticaORS({
  enderecoOrigem,
  enderecoDestino,
  apiKey
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Informe sua chave gratuita do OpenRouteService nas configurações ou use o modo manual.");
  }
  if (!enderecoOrigem?.trim() || !enderecoDestino?.trim()) {
    throw new Error("Preencha o endereço de origem e o de destino.");
  }

  const geocodificar = async (texto) => {
    const url = `https://api.openrouteservice.org/geocode/search?api_key=${encodeURIComponent(
      apiKey.trim()
    )}&text=${encodeURIComponent(texto)}&size=1&boundary.country=BRA`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Falha ao localizar endereço (${resp.status}).`);
    const json = await resp.json();
    const coords = json?.features?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 2) {
      throw new Error(`Endereço não encontrado: "${texto}". Use o modo manual.`);
    }
    return coords;
  };

  const [coordOrigem, coordDestino] = await Promise.all([
    geocodificar(enderecoOrigem),
    geocodificar(enderecoDestino)
  ]);

  const dirResp = await fetch("https://api.openrouteservice.org/v2/directions/driving-car", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: apiKey.trim()
    },
    body: JSON.stringify({
      coordinates: [coordOrigem, coordDestino]
    })
  });

  if (!dirResp.ok) {
    throw new Error(`Erro ao traçar rota (${dirResp.status}). Use o modo manual.`);
  }

  const dirJson = await dirResp.json();
  const resumo = dirJson?.routes?.[0]?.summary;
  if (!resumo) {
    throw new Error("Não foi possível calcular a rota automática. Use o modo manual.");
  }

  return {
    distanciaIdaKm: Math.round((resumo.distance / 1000) * 100) / 100,
    tempoIdaMin: Math.round(resumo.duration / 60)
  };
}
