const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');

// Simple phrase-based translation lookup
const TRANSLATIONS = {
  en: {
    'Welcome to BookNOVA': { fr: 'Bienvenue sur BookNOVA', rw: 'Murakaza neza kuri BookNOVA', sw: 'Karibu kwenye BookNOVA' },
    'Book a hotel': { fr: 'Réserver un hôtel', rw: 'Fata hoteri', sw: 'Hifadhi hoteli' },
    'Search hotels': { fr: 'Rechercher des hôtels', rw: 'Shaka amahoteli', sw: 'Tafuta hoteli' },
    'Top destinations': { fr: 'Meilleures destinations', rw: 'Ahantu heza', sw: 'Mahali bora' },
    'Exclusive deals': { fr: 'Offres exclusives', rw: 'Amasezerano yihariye', sw: 'Ofa za kipekee' },
    'Your booking has been confirmed': { fr: 'Votre réservation a été confirmée', rw: 'Reserwa yawe yemejwe', sw: 'Uhifadhi wako umethibitishwa' },
    'Thank you for your booking': { fr: 'Merci pour votre réservation', rw: 'Urakoze kuza reserwa', sw: 'Asante kwa uhifadhi wako' },
  },
};

function translatePhrase(text, targetLang) {
  const phrases = TRANSLATIONS.en;
  if (phrases[text] && phrases[text][targetLang]) {
    return phrases[text][targetLang];
  }
  return null;
}

// POST /translate - Translate text using AI or phrase lookup
router.post('/', authenticate, async (req, res, next) => {
  try {
    const { text, targetLang, sourceLang = 'en' } = req.body;

    if (!text || !targetLang) {
      return res.status(400).json({ error: 'text and targetLang are required' });
    }

    if (!['fr', 'rw', 'sw', 'en'].includes(targetLang)) {
      return res.status(400).json({ error: 'Unsupported target language' });
    }

    if (targetLang === sourceLang) {
      return res.json({ translatedText: text, sourceLang, targetLang });
    }

    // Try phrase lookup first
    const phraseTranslation = translatePhrase(text, targetLang);
    if (phraseTranslation) {
      return res.json({ translatedText: phraseTranslation, sourceLang, targetLang, method: 'dictionary' });
    }

    // Fallback: return original text with note
    res.json({
      translatedText: text,
      sourceLang,
      targetLang,
      method: 'passthrough',
      note: 'AI translation service not available. Text returned as-is.'
    });
  } catch (err) {
    next(err);
  }
});

// POST /translate/batch - Translate multiple texts at once
router.post('/batch', authenticate, async (req, res, next) => {
  try {
    const { texts, targetLang, sourceLang = 'en' } = req.body;

    if (!Array.isArray(texts) || !targetLang) {
      return res.status(400).json({ error: 'texts (array) and targetLang are required' });
    }

    const translatedTexts = texts.map(text => {
      if (!text) return text;
      const phraseTranslation = translatePhrase(text, targetLang);
      return phraseTranslation || text;
    });

    res.json({ translatedTexts, sourceLang, targetLang });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
