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
const ELEVEN_VOICE_ID = "pNInz6obpgDQGcFmaJgB"; // Adam - works on free tier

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
      { text, model_id: "eleven_flash_v2_5" },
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

    // Save history (skip for guest users since user_id requires a valid UUID)
    if (userId && userId !== "guest") {
      const { error: dbError } = await supabase.from("tts_conversions").insert([
        { input_text: text, audio_url: publicUrl, user_id: userId }
      ]);

      if (dbError) return res.status(500).json({ error: "Database insert error" });
    }

    res.json({
      message: "Audio generated successfully!",
      audioUrl: publicUrl,
    });

  } catch (error) {
    console.error("TTS Error:", error.response?.status, error.response?.data || error.message);
    
    if (error.response) {
      const status = error.response.status;
      if (status === 401) {
        return res.status(500).json({ error: "Invalid ElevenLabs API key. Please check your API key configuration." });
      }
      if (status === 429) {
        return res.status(500).json({ error: "ElevenLabs API quota exceeded. Please check your subscription credits." });
      }
      if (status === 422) {
        return res.status(400).json({ error: "Invalid request to ElevenLabs. The text or voice ID may be invalid." });
      }
      // Try to extract a message from the response
      let detail = "";
      try {
        const data = error.response.data;
        if (Buffer.isBuffer(data)) {
          detail = JSON.parse(data.toString()).detail?.message || data.toString();
        } else if (typeof data === "object") {
          detail = data.detail?.message || JSON.stringify(data);
        }
      } catch (_) {}
      return res.status(500).json({ error: detail || `ElevenLabs API error (status ${status})` });
    }
    
    res.status(500).json({ error: error.message || "Unknown server error" });
  }
});

// ❌ REMOVE app.listen() for Vercel deployment
// Vercel handles server automatically

//////////////////////

// const PORT = process.env.PORT || 5000;

// app.listen(PORT, () => {
//   console.log(`Server running on port ${PORT}`);
// });

/////////////////

module.exports = app;
