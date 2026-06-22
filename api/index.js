const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// Carregar variáveis de ambiente
require('dotenv').config();

const app = express();
app.use(express.json());

// Servir arquivos estáticos do frontend (para execução local)
app.use(express.static(path.join(__dirname, '../public')));

// Configurar o cliente Supabase
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

let supabase = null;
let isDemoMode = true;
let isSchemaMissing = false;

if (supabaseUrl && supabaseKey && supabaseUrl !== 'your_supabase_project_url') {
  try {
    supabase = createClient(supabaseUrl, supabaseKey);
    isDemoMode = false;
    console.log('✅ Conectado ao Supabase com sucesso.');
  } catch (error) {
    console.error('❌ Erro ao inicializar o cliente Supabase:', error.message);
    console.log('⚠️ Iniciando em Modo de Demonstração (banco de dados em memória).');
  }
} else {
  console.log('⚠️ Credenciais do Supabase não encontradas ou inválidas no arquivo .env.');
  console.log('⚠️ Iniciando em Modo de Demonstração (banco de dados em memória).');
}

// Banco de dados em memória para Modo de Demonstração / Fallback
let mockTickets = [
  {
    id: 'mock-1',
    client_name: 'Mariana Azevedo',
    service_type: 'Transição Capilar + Cronograma Capilar',
    phone: '(11) 98765-4321',
    status: 'atendimento_humano',
    created_at: new Date(Date.now() - 3600000 * 2).toISOString() // 2 horas atrás
  },
  {
    id: 'mock-2',
    client_name: 'Beatriz Santos',
    service_type: 'Corte a Seco (Cachos 3B) e Fitagem',
    phone: '(21) 99888-7766',
    status: 'sendo_atendido',
    created_at: new Date(Date.now() - 3600000).toISOString() // 1 hora atrás
  },
  {
    id: 'mock-3',
    client_name: 'Carla Souza',
    service_type: 'Hidratação Profunda de Coco + Finalização',
    phone: '(31) 99111-2233',
    status: 'finalizado',
    created_at: new Date(Date.now() - 3600000 * 5).toISOString() // 5 horas atrás
  }
];

// Rota para verificar o status de configuração
app.get('/api/config', (req, res) => {
  res.json({ isDemoMode, isSchemaMissing });
});

// GET: Obter todos os tickets
app.get('/api/tickets', async (req, res) => {
  if (!isDemoMode && supabase && !isSchemaMissing) {
    try {
      const { data, error } = await supabase
        .from('Clientes_Agente')
        .select('Whats, Nome, atendimento_humano')
        .ilike('atendimento_humano', 'sim');

      if (error) {
        // Detectar se a tabela não existe no schema
        if (error.message && (error.message.includes('Could not find the table') || error.code === 'PGRST116')) {
          isSchemaMissing = true;
          console.log('⚠️ Tabela "Clientes_Agente" não encontrada no Supabase. Alternando para modo Demo Fallback.');
          const sortedMock = [...mockTickets].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
          return res.json(sortedMock);
        }
        throw error;
      }

      // Mapear dados para o formato esperado pelo frontend
      const mapped = data.map((row, idx) => ({
        id: row.Whats || `id-${idx}`,
        client_name: row.Nome || 'Cliente Sem Nome',
        service_type: 'Atendimento via WhatsApp',
        phone: row.Whats || 'Sem WhatsApp',
        status: 'atendimento_humano',
        created_at: new Date().toISOString()
      }));

      return res.json(mapped);
    } catch (error) {
      console.error('Erro ao buscar tickets no Supabase:', error.message);
      return res.status(500).json({ error: 'Erro ao buscar dados do Supabase: ' + error.message });
    }
  } else {
    // Retornar dados mockados filtrados por atendimento_humano
    const activeMock = mockTickets.filter(t => t.status !== 'finalizado');
    return res.json(activeMock);
  }
});

// POST: Criar um novo ticket
app.post('/api/tickets', async (req, res) => {
  const { client_name, service_type, phone } = req.body;

  if (!client_name) {
    return res.status(400).json({ error: 'Nome do cliente é obrigatório.' });
  }

  const newTicket = {
    Nome: client_name,
    Whats: phone || 'Sem contato',
    atendimento_humano: 'Sim'
  };

  if (!isDemoMode && supabase && !isSchemaMissing) {
    try {
      const { data, error } = await supabase
        .from('Clientes_Agente')
        .insert([newTicket])
        .select();

      if (error) throw error;
      
      const mapped = {
        id: data[0].Whats,
        client_name: data[0].Nome,
        service_type: 'Atendimento via WhatsApp',
        phone: data[0].Whats,
        status: 'atendimento_humano',
        created_at: new Date().toISOString()
      };
      return res.status(201).json(mapped);
    } catch (error) {
      console.error('Erro ao criar ticket no Supabase:', error.message);
      return res.status(500).json({ error: 'Erro ao salvar dados no Supabase: ' + error.message });
    }
  } else {
    const createdMock = {
      id: phone || `mock-${Date.now()}`,
      client_name,
      service_type: service_type || 'Atendimento via WhatsApp',
      phone: phone || 'Sem contato',
      status: 'atendimento_humano',
      created_at: new Date().toISOString()
    };
    mockTickets.push(createdMock);
    return res.status(201).json(createdMock);
  }
});

// PUT: Atualizar o status de um ticket (para o Kanban Drag and Drop)
app.put('/api/tickets/:id', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const validStatuses = ['atendimento_humano', 'sendo_atendido', 'finalizado'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Status inválido fornecido.' });
  }

  if (status === 'sendo_atendido') {
    // Não atualizar nada na tabela do Supabase, apenas retornar sucesso para manter em memória no frontend
    return res.json({ id, status: 'sendo_atendido' });
  }

  if (status === 'finalizado') {
    if (!isDemoMode && supabase && !isSchemaMissing) {
      try {
        const { data, error } = await supabase
          .from('Clientes_Agente')
          .update({ atendimento_humano: 'Não' })
          .eq('Whats', id)
          .select();

        if (error) throw error;
        if (data.length === 0) {
          return res.status(404).json({ error: 'Cliente não encontrado.' });
        }
        return res.json({ id, status: 'finalizado' });
      } catch (error) {
        console.error('Erro ao atualizar ticket no Supabase:', error.message);
        return res.status(500).json({ error: 'Erro ao atualizar dados no Supabase: ' + error.message });
      }
    } else {
      // Atualizar no array mock
      const ticketIndex = mockTickets.findIndex(t => t.id === id);
      if (ticketIndex === -1) {
        return res.status(404).json({ error: 'Cliente não encontrado.' });
      }
      mockTickets[ticketIndex].status = 'finalizado';
      return res.json(mockTickets[ticketIndex]);
    }
  }

  // Se voltar para atendimento humano
  if (status === 'atendimento_humano') {
    if (!isDemoMode && supabase && !isSchemaMissing) {
      try {
        const { data, error } = await supabase
          .from('Clientes_Agente')
          .update({ atendimento_humano: 'Sim' })
          .eq('Whats', id)
          .select();

        if (error) throw error;
        return res.json({ id, status: 'atendimento_humano' });
      } catch (error) {
        console.error('Erro ao atualizar ticket no Supabase:', error.message);
        return res.status(500).json({ error: 'Erro ao atualizar dados no Supabase: ' + error.message });
      }
    } else {
      const ticketIndex = mockTickets.findIndex(t => t.id === id);
      if (ticketIndex !== -1) {
        mockTickets[ticketIndex].status = 'atendimento_humano';
        return res.json(mockTickets[ticketIndex]);
      }
      return res.status(404).json({ error: 'Cliente não encontrado.' });
    }
  }
});

// DELETE: Remover um ticket
app.delete('/api/tickets/:id', async (req, res) => {
  const { id } = req.params;

  if (!isDemoMode && supabase && !isSchemaMissing) {
    try {
      const { error } = await supabase
        .from('Clientes_Agente')
        .delete()
        .eq('Whats', id);

      if (error) throw error;
      return res.json({ message: 'Ticket deletado com sucesso.' });
    } catch (error) {
      console.error('Erro ao deletar ticket no Supabase:', error.message);
      return res.status(500).json({ error: 'Erro ao deletar dados no Supabase: ' + error.message });
    }
  } else {
    const ticketIndex = mockTickets.findIndex(t => t.id === id);
    if (ticketIndex === -1) {
      return res.status(404).json({ error: 'Ticket não encontrado.' });
    }
    mockTickets = mockTickets.filter(t => t.id !== id);
    return res.json({ message: 'Ticket deletado com sucesso.' });
  }
});

// Rota curinga para servir o index.html em rotas do frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Inicialização local
if (process.env.NODE_ENV !== 'production' && require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`🚀 Servidor rodando localmente em http://localhost:${PORT}`);
  });
}

module.exports = app;
