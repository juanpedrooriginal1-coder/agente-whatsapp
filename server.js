'use strict';

/**
 * Agente de WhatsApp — API OFICIAL WhatsApp Cloud API (Meta)
 * Qualifica prospects de consórcio Ademicon em Teresina e busca
 * agendar uma reunião de 20 minutos com o André Juan.
 *
 * Regras de conversa (fixas, não remover):
 * - Nunca falar valores/preços/parcelas.
 * - Nunca prometer contemplação nem prazo.
 * - Se pedirem preço: o André apresenta na reunião, conforme o perfil.
 *
 * Variáveis de ambiente:
 * - WHATSAPP_TOKEN            token de acesso da Meta (Graph API)
 * - WHATSAPP_PHONE_NUMBER_ID  ID do número na Cloud API
 * - WHATSAPP_VERIFY_TOKEN     senha definida por você p/ verificar o webhook
 * - PORT                      porta do servidor (Railway define sozinho)
 */

const http = require('node:http');

const {
  WHATSAPP_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_VERIFY_TOKEN,
  PORT = 3000,
} = process.env;

const GRAPH_API_VERSION = 'v21.0';

// ---------------------------------------------------------------------------
// Estado da conversa por número (em memória).
// Em produção com mais de uma instância, troque por Redis/banco.
// ---------------------------------------------------------------------------
const conversas = new Map(); // waId -> { etapa, nome, empresa, objetivo }

function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parecePreco(texto) {
  const t = normalizar(texto);
  return /(preco|valor|quanto custa|quanto e|parcela|mensalidade|entrada|taxa|simulacao|simula)/.test(t);
}

function pareceContemplacao(texto) {
  const t = normalizar(texto);
  return /(contemplac|contempla|prazo|sorteio|lance|quando (sai|pego|recebo)|garant)/.test(t);
}

function pareceHorario(texto) {
  const t = normalizar(texto);
  return /(\d{1,2}\s*(h|:)|segunda|terca|quarta|quinta|sexta|sabado|amanha|hoje|manha|tarde|noite)/.test(t);
}

/**
 * Decide a resposta automática. Função pura, fácil de testar.
 * Retorna { texto, estado }.
 */
function responder(estado, mensagem) {
  const texto = String(mensagem || '').trim();
  const atual = estado || { etapa: 'inicio' };

  // Travas que valem em qualquer etapa.
  if (parecePreco(texto)) {
    return {
      estado: { ...atual, etapa: atual.etapa === 'inicio' ? 'nome' : atual.etapa },
      texto:
        'Sobre valores, eu não passo por aqui: o André apresenta na reunião, ' +
        'conforme o seu perfil e objetivo, sem compromisso. ' +
        (atual.etapa === 'inicio'
          ? 'Pra eu te atender melhor: qual o seu nome?'
          : 'Me confirma um dia e horário pra conversa de 20 minutos?'),
    };
  }

  if (pareceContemplacao(texto)) {
    return {
      estado: { ...atual, etapa: atual.etapa === 'inicio' ? 'nome' : atual.etapa },
      texto:
        'Contemplação depende das regras do grupo e da estratégia de cada um, ' +
        'então não dá pra prometer prazo por aqui. Na reunião o André explica ' +
        'como funciona e monta a estratégia pro seu caso. ' +
        (atual.etapa === 'inicio'
          ? 'Qual o seu nome?'
          : 'Que dia e horário ficam bons pra você?'),
    };
  }

  switch (atual.etapa) {
    case 'inicio':
      return {
        estado: { etapa: 'nome' },
        texto:
          'Olá! Aqui é o atendimento do André Juan, consultor Ademicon em Teresina. ' +
          'Ele ajuda donos de empresa a planejar expansão e patrimônio sem descapitalizar o caixa. ' +
          'Qual o seu nome?',
      };

    case 'nome':
      return {
        estado: { ...atual, etapa: 'empresa', nome: texto },
        texto: `Prazer, ${texto.split(' ')[0]}! Qual é a sua empresa ou ramo de atuação aqui em Teresina?`,
      };

    case 'empresa':
      return {
        estado: { ...atual, etapa: 'objetivo', empresa: texto },
        texto:
          'Entendi. E hoje o seu objetivo maior é qual: ponto próprio, ' +
          'equipamento, frota, expansão da empresa ou patrimônio pessoal?',
      };

    case 'objetivo':
      return {
        estado: { ...atual, etapa: 'horario', objetivo: texto },
        texto:
          'Perfeito, é exatamente esse tipo de planejamento que o André monta. ' +
          'Ele faz uma conversa rápida de 20 minutos, sem compromisso, pra entender seu momento ' +
          'e apresentar a estratégia. Que dia e horário ficam bons pra você?',
      };

    case 'horario':
      if (pareceHorario(texto)) {
        return {
          estado: { ...atual, etapa: 'confirmado', horario: texto },
          texto:
            `Anotado: ${texto}. Vou passar pro André confirmar com você por aqui. ` +
            'Se precisar remarcar, é só chamar. Obrigado!',
        };
      }
      return {
        estado: atual,
        texto: 'Me passa um dia e um horário, por exemplo: "amanhã às 10h" ou "quinta à tarde".',
      };

    case 'confirmado':
      return {
        estado: atual,
        texto:
          'Recebido! O André já foi avisado e confirma com você. ' +
          'Se surgir alguma dúvida antes, pode mandar por aqui.',
      };

    default:
      return { estado: { etapa: 'inicio' }, texto: 'Olá! Qual o seu nome?' };
  }
}

// ---------------------------------------------------------------------------
// Envio pela Graph API (Cloud API oficial)
// ---------------------------------------------------------------------------
async function enviarTexto(para, texto) {
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    console.warn('[aviso] WHATSAPP_TOKEN/WHATSAPP_PHONE_NUMBER_ID não definidos; mensagem não enviada:', texto);
    return;
  }
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const resposta = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: para,
      type: 'text',
      text: { body: texto },
    }),
  });
  if (!resposta.ok) {
    console.error('[erro] envio falhou', resposta.status, await resposta.text());
  }
}

// ---------------------------------------------------------------------------
// Servidor HTTP
// ---------------------------------------------------------------------------
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  // Saúde / página inicial
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Agente WhatsApp Ademicon no ar. Webhook em /webhook');
  }

  if (req.method === 'GET' && url.pathname === '/privacy') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Política de Privacidade — André Juan / Ademicon Teresina</title></head><body style="font-family:Arial,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.6;color:#222"><h1>Política de Privacidade</h1><p>Esta página descreve como o atendimento de André Juan, consultor Ademicon em Teresina, trata os dados de quem conversa pelo WhatsApp.</p><h2>Dados coletados</h2><p>Coletamos apenas os dados fornecidos durante a conversa, como nome, número de telefone e as informações compartilhadas para qualificar o atendimento e agendar uma reunião.</p><h2>Uso dos dados</h2><p>Os dados são usados somente para responder às mensagens, entender o objetivo do contato e dar continuidade ao atendimento comercial solicitado.</p><h2>Compartilhamento</h2><p>Não vendemos nem compartilhamos seus dados pessoais com terceiros para fins de marketing.</p><h2>Exclusão dos dados</h2><p>Você pode solicitar a exclusão dos seus dados a qualquer momento pelo Instagram <a href="https://instagram.com/andrejuan01">@andrejuan01</a>.</p></body></html>`); } // Verificação do webhook (a Meta chama com hub.challenge)
  if (req.method === 'GET' && url.pathname === '/webhook') {
    const modo = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const desafio = url.searchParams.get('hub.challenge');
    if (modo === 'subscribe' && token && token === WHATSAPP_VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(desafio || '');
    }
    res.writeHead(403);
    return res.end('Token de verificação inválido');
  }

  // Recebimento de mensagens
  if (req.method === 'POST' && url.pathname === '/webhook') {
    let corpoBruto = '{}';
    try {
      corpoBruto = await lerCorpo(req);
    } catch {
      corpoBruto = '{}';
    }
    // Responde 200 rápido (a Meta reenvia se demorar) e processa depois.
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));

    try {
      const corpo = JSON.parse(corpoBruto || '{}');
      const mensagens =
        corpo?.entry?.flatMap((e) =>
          (e.changes || []).flatMap((c) => c.value?.messages || []),
        ) || [];

      for (const msg of mensagens) {
        if (msg.type !== 'text' || !msg.from) continue;
        const estado = conversas.get(msg.from);
        const { texto, estado: novoEstado } = responder(estado, msg.text?.body);
        conversas.set(msg.from, novoEstado);
        console.log(`[conversa] ${msg.from} etapa=${novoEstado.etapa}`);
        await enviarTexto(msg.from, texto);
      }
    } catch (erro) {
      console.error('[erro] processando webhook', erro);
    }
    return;
  }

  res.writeHead(404);
  res.end('Não encontrado');
});

if (require.main === module) {
  servidor.listen(PORT, () => {
    console.log(`Agente ouvindo na porta ${PORT}`);
    if (!WHATSAPP_VERIFY_TOKEN) console.warn('[aviso] defina WHATSAPP_VERIFY_TOKEN');
  });
}

module.exports = { responder, servidor };
