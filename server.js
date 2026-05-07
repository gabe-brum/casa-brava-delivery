const http = require("http");

// ─── Regras de entrega ───────────────────────────────────────────────────────
const TAXA_ITAJAI = 3.0;
const TAXA_PRAIA_BRAVA = 1.0;
const TAXA_BALNEARIO = 3.0;

// Termos que identificam cada localidade (case-insensitive)
const TERMOS_PRAIA_BRAVA = ["praia brava"];

const TERMOS_ITAJAI = [
  "itajaí",
  "itajai",
  "itajái", // variação com acento diferente
];

const TERMOS_BALNEARIO = [
  "balneário camboriú",
  "balneario camboriu",
  "balneário camboriu",
  "balneario camboriú",
  "bal. camboriú",
  "bc",
];

function normalizar(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, ""); // remove acentos
}

function calcularTaxa(endereco) {
  const norm = normalizar(endereco);

  // 1. Praia Brava tem prioridade (subconjunto de Itajaí)
  const ehPraiaBrava = TERMOS_PRAIA_BRAVA.some((t) =>
    norm.includes(normalizar(t))
  );
  if (ehPraiaBrava) {
    return {
      taxa: TAXA_PRAIA_BRAVA,
      mensagem: `✅ Taxa de entrega para Praia Brava (Itajaí): R$ ${TAXA_PRAIA_BRAVA.toFixed(2)}`,
      cidade: "Praia Brava - Itajaí/SC",
    };
  }

  // 2. Balneário Camboriú
  const ehBalneario = TERMOS_BALNEARIO.some((t) =>
    norm.includes(normalizar(t))
  );
  if (ehBalneario) {
    return {
      taxa: TAXA_BALNEARIO,
      mensagem: `✅ Taxa de entrega para Balneário Camboriú: R$ ${TAXA_BALNEARIO.toFixed(2)}`,
      cidade: "Balneário Camboriú/SC",
    };
  }

  // 3. Itajaí (geral)
  const ehItajai = TERMOS_ITAJAI.some((t) => norm.includes(normalizar(t)));
  if (ehItajai) {
    return {
      taxa: TAXA_ITAJAI,
      mensagem: `✅ Taxa de entrega para Itajaí: R$ ${TAXA_ITAJAI.toFixed(2)}`,
      cidade: "Itajaí/SC",
    };
  }

  // 4. Fora da área de entrega
  return {
    taxa: null,
    mensagem:
      "Infelizmente não fazemos entregas para seu endereço.",
    cidade: null,
  };
}

// ─── Servidor HTTP ────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  // Apenas POST em /taxa-entrega
  if (req.method !== "POST" || req.url !== "/taxa-entrega") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ erro: "Rota não encontrada" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => (body += chunk));

  req.on("end", () => {
    try {
      const dados = JSON.parse(body);
      const endereco = dados.endereco_entrega || "";

      if (!endereco.trim()) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ erro: "Campo 'endereco' é obrigatório." }));
        return;
      }

      const resultado = calcularTaxa(endereco);

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(resultado));
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ erro: "JSON inválido no body da requisição." }));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`✅ Servidor rodando na porta ${PORT}`);
  console.log(`📬 Endpoint: POST http://localhost:${PORT}/taxa-entrega`);
});
