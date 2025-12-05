// server/index.js

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { createClient } = require("@supabase/supabase-js");

const app = express();
app.use(cors({
  origin: "*",
}));
app.use(express.json());

// Supabase initialization
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

// ElevenLabs API
const ELEVEN_API_KEY = process.env.ELEVEN_API_KEY;
const ELEVEN_VOICE_ID = "21m00Tcm4TlvDq8ikWAM";

app.get("/", (req, res) => {
  res.send("ElevenLabs TTS Backend is running on Vercel!");
});

app.post("/api/convert", async (req, res) => {
  const text = req.body.text;
  const userId = req.body.user_id;

  if (!text) return res.status(400).json({ error: "Text input is required." });
  if (!userId) return res.status(400).json({ error: "user_id is required." });

  try {
    // ElevenLabs TTS request
    const ttsResponse = await axios.post(
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE_ID}`,
      { text, model_id: "eleven_multilingual_v2" },
      {
        headers: {
          "xi-api-key": ELEVEN_API_KEY,
          "Content-Type": "application/json",
        },
        responseType: "arraybuffer",
      }
    );

    const audioBuffer = Buffer.from(ttsResponse.data);

    // Upload audio to Supabase
    const fileName = `${Date.now()}-tts.mp3`;
    const filePath = `tts_audio/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from("tts-bucket")
      .upload(filePath, audioBuffer, { contentType: "audio/mpeg" });

    if (uploadError) return res.status(500).json({ error: "Supabase upload error" });

    // Generate public URL
    const { data: { publicUrl } } = supabase.storage
      .from("tts-bucket")
      .getPublicUrl(filePath);

    // Save history
    const { error: dbError } = await supabase.from("tts_conversions").insert([
      { input_text: text, audio_url: publicUrl, user_id: userId }
    ]);

    if (dbError) return res.status(500).json({ error: "Database insert error" });

    res.json({
      message: "Audio generated successfully!",
      audioUrl: publicUrl,
    });

  } catch (error) {
    console.error(error.response?.data || error);
    res.status(500).json({ error: error.message });
  }
});

// ❌ REMOVE app.listen()
// Vercel handles server automatically

module.exports = app;
