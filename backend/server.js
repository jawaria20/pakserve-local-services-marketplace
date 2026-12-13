// PakServe backend: entry point (Module 0, Task 0.7)
// Starts the Express web server and defines the health-check route.

const express = require('express');

const app = express();

// Port number: read from the .env file, or use 5000 if it is not set.
const PORT = process.env.PORT || 5000;

// Health check (SDD Section 11.2, Step 8): confirms the API is running.
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'PakServe API is running' });
});

// Start listening for requests.
app.listen(PORT, () => {
  console.log(`PakServe API listening on http://localhost:${PORT}`);
});