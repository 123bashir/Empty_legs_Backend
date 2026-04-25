import pool from '../db/index.js';

export const getSavedRoutes = async (req, res) => {
  try {
    const [routes] = await pool.query(
      'SELECT * FROM saved_routes WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(routes);
  } catch (error) {
    console.error('GetSavedRoutes Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const createSavedRoute = async (req, res) => {
  const { origin_airport_code, destination_airport_code, max_budget, earliest_date, latest_date } = req.body;

  try {
    const [result] = await pool.query(
      'INSERT INTO saved_routes (user_id, origin_airport_code, destination_airport_code, max_budget, earliest_date, latest_date) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, origin_airport_code, destination_airport_code, max_budget || null, earliest_date || null, latest_date || null]
    );

    const [newRoute] = await pool.query('SELECT * FROM saved_routes WHERE id = ?', [result.insertId]);
    res.status(201).json(newRoute[0]);
  } catch (error) {
    console.error('CreateSavedRoute Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const toggleSavedRoute = async (req, res) => {
  const { id } = req.params;
  const { is_active } = req.body;

  try {
    await pool.query(
      'UPDATE saved_routes SET is_active = ? WHERE id = ? AND user_id = ?',
      [is_active ? 1 : 0, id, req.user.id]
    );
    res.json({ message: 'Status updated' });
  } catch (error) {
    console.error('ToggleSavedRoute Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

export const deleteSavedRoute = async (req, res) => {
  const { id } = req.params;

  try {
    await pool.query('DELETE FROM saved_routes WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.status(204).end();
  } catch (error) {
    console.error('DeleteSavedRoute Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};
