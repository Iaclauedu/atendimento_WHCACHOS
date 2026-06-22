const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

async function run() {
  try {
    const { data, error } = await supabase
      .from('Clientes_Agente')
      .select('*');

    if (error) {
      console.log('Fetch error:', error);
    } else {
      console.log('All rows count:', data.length);
      console.log('Rows data:', data);
    }
  } catch (err) {
    console.error('Catch error:', err);
  }
}

run();
