// Portal Atendimento Wh_Cachos - Frontend Logic

// Estado global da aplicação
let ticketsState = [];
let draggingCardId = null;
let isDemoMode = true;
let isSchemaMissing = false;
let pollingIntervalId = null;
const POLLING_RATE_MS = 5000; // Sincroniza a cada 5 segundos

// Elementos do DOM
const columnsContainers = {
  atendimento_humano: document.getElementById('cards-atendimento-humano'),
  sendo_atendido: document.getElementById('cards-sendo-atendido'),
  finalizado: document.getElementById('cards-finalizado')
};

const counters = {
  atendimento_humano: document.getElementById('count-human'),
  sendo_atendido: document.getElementById('count-active'),
  finalizado: document.getElementById('count-done'),
  stat_human: document.getElementById('stat-count-human'),
  stat_active: document.getElementById('stat-count-active'),
  stat_done: document.getElementById('stat-count-done')
};

const connectionBadge = document.getElementById('connection-badge');
const connectionText = document.getElementById('connection-text');
const demoBanner = document.getElementById('demo-banner');

// Elementos de Modais
const modalTicket = document.getElementById('modal-ticket');
const btnNewTicket = document.getElementById('btn-new-ticket');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelTicket = document.getElementById('btn-cancel-ticket');
const formNewTicket = document.getElementById('form-new-ticket');

// --- Inicialização ---
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  checkConfiguration();
  fetchTickets();
  startPolling();
});

// --- Event Listeners ---
function setupEventListeners() {
  // Controle de abertura do Modal
  btnNewTicket.addEventListener('click', openModal);
  btnCloseModal.addEventListener('click', closeModal);
  btnCancelTicket.addEventListener('click', closeModal);
  modalTicket.addEventListener('click', (e) => {
    if (e.target === modalTicket) closeModal();
  });

  // Envio do formulário
  formNewTicket.addEventListener('submit', handleFormSubmit);

  // Eventos de Drag & Drop nas colunas
  const columns = document.querySelectorAll('.kanban-column');
  columns.forEach(column => {
    column.addEventListener('dragover', handleDragOver);
    column.addEventListener('dragleave', handleDragLeave);
    column.addEventListener('drop', handleDrop);
  });
}

// --- Funções de API ---

// Verificar configuração do backend (Supabase ou Demo)
async function checkConfiguration() {
  try {
    const response = await fetch('/api/config');
    const data = await response.json();
    isDemoMode = data.isDemoMode;
    isSchemaMissing = data.isSchemaMissing;

    updateConnectionStatusBadge(isDemoMode, isSchemaMissing);
  } catch (error) {
    console.error('Erro ao verificar configurações:', error);
    updateConnectionStatusBadge(true, false); // Fallback para demonstração se falhar
  }
}

// Buscar todos os tickets do servidor
async function fetchTickets() {
  // Se o usuário estiver arrastando um card, não atualizamos o DOM para evitar interromper o drag
  if (draggingCardId) return;

  try {
    const response = await fetch('/api/tickets');
    if (!response.ok) throw new Error('Falha ao buscar tickets');
    
    const tickets = await response.json();
    
    // Obter IDs salvos localmente em atendimento activo
    const savedSendoAtendido = JSON.parse(localStorage.getItem('sendo_atendido_ids') || '[]');
    
    // Preservar estado 'sendo_atendido' mantido localmente na tela
    const updatedTickets = tickets.map(fetchedTicket => {
      const isSavedLocal = savedSendoAtendido.includes(fetchedTicket.id);
      const localTicket = ticketsState.find(t => t.id === fetchedTicket.id);
      
      if (isSavedLocal || (localTicket && localTicket.status === 'sendo_atendido')) {
        // Garantir que esteja na lista local do localStorage
        if (!isSavedLocal) {
          savedSendoAtendido.push(fetchedTicket.id);
        }
        return { ...fetchedTicket, status: 'sendo_atendido' };
      }
      return fetchedTicket;
    });

    // Sincronizar e limpar IDs no localStorage que não existem mais no banco de dados
    const fetchedIds = tickets.map(t => t.id);
    const cleanedSendoAtendido = savedSendoAtendido.filter(id => fetchedIds.includes(id));
    localStorage.setItem('sendo_atendido_ids', JSON.stringify(cleanedSendoAtendido));

    ticketsState = updatedTickets;
    
    // Verificamos a configuração novamente para o caso da tabela ter sido criada e o status no servidor mudar
    if (isSchemaMissing) {
      checkConfiguration();
    }
    
    renderBoard();
  } catch (error) {
    console.error('Erro ao carregar tickets:', error);
  }
}

// Criar um novo ticket no backend
async function createNewTicket(ticketData) {
  try {
    const response = await fetch('/api/tickets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(ticketData)
    });

    if (!response.ok) {
      const errorMsg = await response.json();
      throw new Error(errorMsg.error || 'Erro ao criar ticket');
    }

    const newTicket = await response.json();
    ticketsState.push(newTicket);
    renderBoard();
    closeModal();
  } catch (error) {
    alert(`Erro ao salvar atendimento: ${error.message}`);
  }
}

// Atualizar status do ticket no backend (Drag and Drop)
async function updateTicketStatus(ticketId, newStatus) {
  try {
    // Atualizar localStorage antes de fazer a requisição de atualização
    const savedSendoAtendido = JSON.parse(localStorage.getItem('sendo_atendido_ids') || '[]');
    if (newStatus === 'sendo_atendido') {
      if (!savedSendoAtendido.includes(ticketId)) {
        savedSendoAtendido.push(ticketId);
      }
    } else {
      const idx = savedSendoAtendido.indexOf(ticketId);
      if (idx !== -1) {
        savedSendoAtendido.splice(idx, 1);
      }
    }
    localStorage.setItem('sendo_atendido_ids', JSON.stringify(savedSendoAtendido));

    const response = await fetch(`/api/tickets/${ticketId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ status: newStatus })
    });

    if (!response.ok) throw new Error('Falha ao atualizar status');

    const updatedTicket = await response.json();
    
    // Atualizar estado local
    const index = ticketsState.findIndex(t => t.id === ticketId);
    if (index !== -1) {
      ticketsState[index] = { ...ticketsState[index], ...updatedTicket };
    }
    
    renderBoard();
  } catch (error) {
    console.error('Erro ao atualizar status do ticket:', error);
    // Recarregar o board para restaurar posição original do card em caso de falha
    fetchTickets();
  }
}

// Deletar ticket no backend
async function deleteTicket(ticketId) {
  if (!confirm('Deseja realmente remover este atendimento da fila?')) return;

  try {
    const response = await fetch(`/api/tickets/${ticketId}`, {
      method: 'DELETE'
    });

    if (!response.ok) throw new Error('Falha ao deletar ticket');

    // Remover do localStorage se estivesse lá
    const savedSendoAtendido = JSON.parse(localStorage.getItem('sendo_atendido_ids') || '[]');
    const idx = savedSendoAtendido.indexOf(ticketId);
    if (idx !== -1) {
      savedSendoAtendido.splice(idx, 1);
      localStorage.setItem('sendo_atendido_ids', JSON.stringify(savedSendoAtendido));
    }

    ticketsState = ticketsState.filter(t => t.id !== ticketId);
    renderBoard();
  } catch (error) {
    console.error('Erro ao deletar ticket:', error);
    alert('Erro ao excluir ticket do servidor.');
  }
}

// --- Renderização do Kanban ---
function renderBoard() {
  // Limpar colunas
  Object.values(columnsContainers).forEach(container => {
    container.innerHTML = '';
  });

  // Agrupar tickets por status
  const groupedTickets = {
    atendimento_humano: [],
    sendo_atendido: [],
    finalizado: []
  };

  ticketsState.forEach(ticket => {
    // Não renderizar cartões com status 'finalizado' para que sejam removidos da tela instantaneamente
    if (ticket.status !== 'finalizado' && groupedTickets[ticket.status]) {
      groupedTickets[ticket.status].push(ticket);
    }
  });

  // Renderizar cards em cada coluna
  Object.keys(groupedTickets).forEach(status => {
    const container = columnsContainers[status];
    const tickets = groupedTickets[status];

    // Atualizar contadores
    counters[status].textContent = tickets.length;
    
    // Atualizar estatísticas superiores
    if (status === 'atendimento_humano') counters.stat_human.textContent = tickets.length;
    if (status === 'sendo_atendido') counters.stat_active.textContent = tickets.length;
    if (status === 'finalizado') counters.stat_done.textContent = tickets.length;

    if (tickets.length === 0) {
      container.appendChild(createEmptyStateMessage(status));
    } else {
      tickets.forEach(ticket => {
        container.appendChild(createTicketCard(ticket));
      });
    }
  });

  // Recarregar os ícones do Lucide para os novos elementos injetados
  lucide.createIcons();
}

// Criar o elemento HTML do card de ticket
function createTicketCard(ticket) {
  const card = document.createElement('div');
  card.className = 'ticket-card';
  card.setAttribute('draggable', 'true');
  card.setAttribute('data-id', ticket.id);

  // Formatando data
  const dateObj = new Date(ticket.created_at);
  const timeFormatted = dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dateFormatted = dateObj.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

  card.innerHTML = `
    <div class="ticket-header">
      <h3 class="ticket-client-name">${escapeHTML(ticket.client_name)}</h3>
      <button class="btn-delete-ticket" title="Remover atendimento" onclick="event.stopPropagation(); deleteTicket('${ticket.id}')">
        <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
      </button>
    </div>
    <div class="ticket-service">${escapeHTML(ticket.service_type)}</div>
    <div class="ticket-meta">
      <div class="meta-item">
        <i data-lucide="phone" style="width: 12px; height: 12px;"></i>
        <span>${escapeHTML(ticket.phone)}</span>
      </div>
      <div class="meta-item">
        <i data-lucide="clock" style="width: 12px; height: 12px;"></i>
        <span>${dateFormatted} às ${timeFormatted}</span>
      </div>
    </div>
  `;

  // Eventos de Drag & Drop para o card
  card.addEventListener('dragstart', handleDragStart);
  card.addEventListener('dragend', handleDragEnd);

  return card;
}

// Mensagem exibida quando a coluna está vazia
function createEmptyStateMessage(status) {
  const div = document.createElement('div');
  div.className = 'empty-message';
  
  let iconName = 'sparkles';
  let message = 'Fila vazia';
  
  if (status === 'atendimento_humano') {
    iconName = 'smile';
    message = 'Ninguém aguardando na fila';
  } else if (status === 'sendo_atendido') {
    iconName = 'scissors';
    message = 'Nenhum cliente em atendimento';
  } else if (status === 'finalizado') {
    iconName = 'check-circle-2';
    message = 'Nenhum atendimento finalizado hoje';
  }

  div.innerHTML = `
    <i data-lucide="${iconName}" style="width: 32px; height: 32px;"></i>
    <span>${message}</span>
  `;
  return div;
}

// --- Funções Auxiliares de UI ---

// Atualiza o crachá visual no topo informando se está no Supabase online ou memória local
function updateConnectionStatusBadge(demoMode, schemaMissing) {
  connectionBadge.className = 'badge'; // Reset
  
  if (schemaMissing) {
    connectionBadge.classList.add('badge-demo');
    connectionText.innerHTML = '<i data-lucide="alert-circle"></i> Supabase (Sem Tabela "tickets")';
    
    // Atualizar banner de aviso com informação da tabela ausente
    demoBanner.innerHTML = `
      <div class="banner-content">
        <i data-lucide="alert-triangle"></i>
        <span>
          <strong>Tabela "tickets" não encontrada no Supabase:</strong> A conexão com o banco de dados foi estabelecida com sucesso, mas a tabela <code>tickets</code> não existe. O sistema está usando dados simulados. Siga as instruções no rodapé para criar a tabela em seu console Supabase.
        </span>
      </div>
    `;
    demoBanner.classList.remove('hidden');
  } else if (demoMode) {
    connectionBadge.classList.add('badge-demo');
    connectionText.innerHTML = '<i data-lucide="database-backup"></i> Modo de Demonstração (Local)';
    
    demoBanner.innerHTML = `
      <div class="banner-content">
        <i data-lucide="alert-triangle"></i>
        <span>
          <strong>Modo de Demonstração Ativo:</strong> As credenciais do Supabase não foram configuradas no arquivo <code>.env</code>. Os dados estão sendo salvos localmente na memória do servidor.
        </span>
      </div>
    `;
    demoBanner.classList.remove('hidden');
  } else {
    connectionBadge.classList.add('badge-online');
    connectionText.innerHTML = '<i data-lucide="cloud-lightning"></i> Supabase Online';
    demoBanner.classList.add('hidden');
  }
  lucide.createIcons();
}

// Abertura/Fechamento do Modal
function openModal() {
  modalTicket.classList.remove('hidden');
  document.getElementById('client_name').focus();
}

function closeModal() {
  modalTicket.classList.add('hidden');
  formNewTicket.reset();
}

// Submit do formulário do ticket
function handleFormSubmit(e) {
  e.preventDefault();

  const formData = new FormData(formNewTicket);
  const clientName = formData.get('client_name').trim();
  const phone = formData.get('phone').trim();
  const serviceType = formData.get('service_type');

  if (!clientName || !serviceType) return;

  createNewTicket({
    client_name: clientName,
    phone: phone || 'Sem contato',
    service_type: serviceType
  });
}

// --- Lógica do Drag and Drop Nativo ---

function handleDragStart(e) {
  draggingCardId = this.getAttribute('data-id');
  this.classList.add('dragging');
  
  // Parar temporariamente o polling enquanto o usuário arrasta, para evitar que
  // uma atualização automática no fundo resete o card ou quebre o drag.
  stopPolling();
}

function handleDragEnd(e) {
  this.classList.remove('dragging');
  draggingCardId = null;
  
  // Limpar classes de hover das colunas
  document.querySelectorAll('.kanban-column').forEach(col => {
    col.classList.remove('drag-over');
  });

  // Retomar o polling automático
  startPolling();
}

function handleDragOver(e) {
  e.preventDefault(); // Necessário para permitir a queda (drop)
  const column = e.currentTarget;
  column.classList.add('drag-over');
}

function handleDragLeave(e) {
  const column = e.currentTarget;
  column.classList.remove('drag-over');
}

function handleDrop(e) {
  e.preventDefault();
  const column = e.currentTarget;
  column.classList.remove('drag-over');

  const newStatus = column.getAttribute('data-status');
  
  if (draggingCardId && newStatus) {
    // Achar o card correspondente no estado local e checar se mudou de coluna
    const ticket = ticketsState.find(t => t.id === draggingCardId);
    
    if (ticket && ticket.status !== newStatus) {
      // Otimização visual instantânea no local
      ticket.status = newStatus;
      renderBoard();
      
      // Persistir a mudança no backend
      updateTicketStatus(draggingCardId, newStatus);
    }
  }
}

// --- Controle de Sincronização Periódica ---
function startPolling() {
  if (pollingIntervalId) clearInterval(pollingIntervalId);
  pollingIntervalId = setInterval(fetchTickets, POLLING_RATE_MS);
}

function stopPolling() {
  if (pollingIntervalId) {
    clearInterval(pollingIntervalId);
    pollingIntervalId = null;
  }
}

// Escapar HTML para evitar XSS básico
function escapeHTML(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
