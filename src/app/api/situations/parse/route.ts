import { NextResponse } from 'next/server';
import { Situation } from '@/lib/definitions';

export async function POST(req: Request) {
  try {
    const { url, text } = await req.json();

    let rawText = '';

    if (url) {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch from URL');
      }
      const html = await response.text();
      // Extremely basic HTML to text:
      // Replace <br> and <p> closures with newlines to keep structure
      let processed = html.replace(/<br\s*\/?>/gi, '\n');
      processed = processed.replace(/<\/p>/gi, '\n\n');
      // Strip all other HTML tags
      processed = processed.replace(/<[^>]+>/g, '');
      // Decode basic HTML entities
      processed = processed.replace(/&nbsp;/g, ' ').replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>');
      rawText = processed;
    } else if (text) {
      rawText = text;
    } else {
      return NextResponse.json({ error: 'Provide url or text' }, { status: 400 });
    }

    // Now parse the raw text
    const lines = rawText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const situations: Situation[] = [];
    let currentSituation: Partial<Situation> = {};

    for (const line of lines) {
      const lowerLine = line.toLowerCase();
      
      if (lowerLine.startsWith('název:')) {
        if (currentSituation.title && currentSituation.situation) {
          // Push previous situation
          if (isValidSituation(currentSituation)) {
             situations.push(currentSituation as Situation);
          }
          currentSituation = {};
        }
        currentSituation.id = 'sit_' + Math.random().toString(36).substring(2, 9);
        currentSituation.title = line.substring('název:'.length).trim();
      } else if (lowerLine.startsWith('čas zápasu:')) {
        currentSituation.time = line.substring('čas zápasu:'.length).trim();
      } else if (lowerLine.startsWith('situace:')) {
        currentSituation.situation = line.substring('situace:'.length).trim();
      } else if (lowerLine.startsWith('odpovědi:')) {
        const ops = line.substring('odpovědi:'.length).trim().split(',').map(o => o.trim());
        currentSituation.options = ops;
      } else if (lowerLine.startsWith('správná odpověď:')) {
        const correctText = line.substring('správná odpověď:'.length).trim();
        if (currentSituation.options) {
            const index = currentSituation.options.findIndex(o => o.toLowerCase() === correctText.toLowerCase());
            currentSituation.correctOptionIndex = index >= 0 ? index : 0;
        }
      }
    }
    
    if (isValidSituation(currentSituation)) {
      situations.push(currentSituation as Situation);
    }

    return NextResponse.json({ situations });

  } catch (error) {
    console.error('Error parsing situations:', error);
    return NextResponse.json({ error: 'Failed to parse situations' }, { status: 500 });
  }
}

function isValidSituation(sit: Partial<Situation>): boolean {
    return !!(sit.title && sit.situation && sit.options && sit.options.length > 0 && typeof sit.correctOptionIndex === 'number');
}
