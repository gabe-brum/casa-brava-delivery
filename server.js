const http = require("http");
const https = require("https");

// ─── Configuração ─────────────────────────────────────────────────────────────
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;

// Coordenadas do restaurante (usado como bias de localização para o Google)
const RESTAURANTE_LAT = -26.9078;
const RESTAURANTE_LNG = -48.6303;

// Taxas
const TAXA_PRAIA_BRAVA = 1.0;
const TAXA_ITAJAI = 3.0;
const TAXA_BALNEARIO = 3.0;

// ─── Geocoding via Google Maps ────────────────────────────────────────────────
function geocodificarEndereco(endereco) {
  return new Promise((resolve, reject) => {
    // Adiciona contexto regional para melhorar precisão quando cliente digita só rua + número
    const enderecoComContexto = `${endereco}, SC, Brasil`;
    const query = encodeURIComponent(enderecoComContexto);

    // location bias: raio de 20km ao redor do restaurante
    const bounds = `${RESTAURANTE_LAT - 0.2},${RESTAURANTE_LNG - 0.2}|${RESTAURANTE_LAT + 0.2},${RESTAURANTE_LNG + 0.2}`;
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${query}&bounds=${bounds}&region=br&language=pt-BR&key=${GOOGLE_API_KEY}`;

    https.get(url, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error("Falha ao parsear resposta do Google"));
        }
      });
    }).on("error", reject);
  });
}

// ─── Extrai bairro e cidade dos componentes retornados pelo Google ────────────
function extrairLocalizacao(resultado) {
  const componentes = resultado.address_components || [];

  let bairro = "";
  let cidade = "";
  let estado = "";

  for (const comp of componentes) {
    if (comp.types.includes("sublocality") || comp.types.includes("sublocality_level_1") || comp.types.includes("neighborhood")) {
      bairro = comp.long_name;
    }
    if (comp.types.includes("administrative_area_level_2")) {
      cidade = comp.long_name;
    }
    if (comp.types.includes("administrative_area_level_1")) {
      estado = comp.short_name; // ex: "SC"
    }
  }

  return { bairro, cidade, estado };
}

function normalizar(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

// ─── Regra de negócio ─────────────────────────────────────────────────────────
function calcularTaxaPorLocalizacao({ bairro, cidade, estado }) {
  const normBairro = normalizar(bairro);
  const normCidade = normalizar(cidade);
  const normEstado = normalizar(estado);

  // Fora de SC
  if (normEstado && normEstado !== "sc") {
    return {
      taxa_entrega: null,
      mensagem: "Infelizmente não fazemos entregas para seu endereço.",
      cidade: null,
    };
  }

  // Praia Brava em Itajaí
  if (normCidade.includes("itajai") && normBairro.includes("praia brava")) {
    return {
      taxa_entrega: TAXA_PRAIA_BRAVA,
      mensagem: `✅ Taxa de entrega para Praia Brava (Itajaí): R$ ${TAXA_PRAIA_BRAVA.toFixed(2)}`,
      cidade: "Praia Brava - Itajaí/SC",
    };
  }

  // Itajaí (qualquer outro bairro)
  if (normCidade.includes("itajai")) {
    return {
      taxa_entrega: TAXA_ITAJAI,
      mensagem: `✅ Taxa de entrega para Itajaí: R$ ${TAXA_ITAJAI.toFixed(2)}`,
      cidade: "Itajaí/SC",
    };
  }

  // Balneário Camboriú
  if (normCidade.includes("balneario camboriu") || normCidade.includes("balneário camboriú")) {
    return {
      taxa_entrega: TAXA_BALNEARIO,
      mensagem: `✅ Taxa de entrega para Balneário Camboriú: R$ ${TAXA_BALNEARIO.toFixed(2)}`,
      cidade: "Balneário Camboriú/SC",
    };
  }

  // Fora da área
  return {
    taxa_entrega: null,
    mensagem: "Infelizmente não fazemos entregas para seu endereço.",
    cidade: null,
  };
}

// ─── Servidor HTTP ─────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/taxa-entrega") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ erro: "Rota não encontrada" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => (body += chunk));

  req.on("end", async () => {
    try {
      const dados = JSON.parse(body);
      const endereco = (dados.endereco || "").trim();

      if (!endereco) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ erro: "Campo 'endereco' é obrigatório." }));
        return;
      }

      if (!GOOGLE_API_KEY) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ erro: "GOOGLE_API_KEY não configurada no servidor." }));
        return;
      }

      // Chama o Google Geocoding
      const geoResponse = await geocodificarEndereco(endereco);

      if (geoResponse.status !== "OK" || !geoResponse.results || geoResponse.results.length === 0) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          taxa_entrega: null,
          mensagem: "Não consegui identificar seu endereço. Pode informar o bairro e cidade também?",
          cidade: null,
        }));
        return;
      }

      // Pega o primeiro resultado (mais relevante)
      const localizacao = extrairLocalizacao(geoResponse.results[0]);
      const resultado = calcularTaxaPorLocalizacao(localizacao);

      // Log para debug no Railway
      console.log(`[Pedido] Endereço: "${endereco}" → cidade: "${localizacao.cidade}" | bairro: "${localizacao.bairro}" | taxa: ${resultado.taxa_entrega}`);

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(resultado));

    } catch (e) {
      console.error("Erro interno:", e.message);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ erro: "Erro interno no servidor." }));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`✅ Servidor rodando na porta ${PORT}`);
  console.log(`📬 Endpoint: POST http://localhost:${PORT}/taxa-entrega`);
});
