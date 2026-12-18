package com.example.collabodraw.service;

import com.example.collabodraw.model.entity.Board;
import com.example.collabodraw.repository.BoardRepository;
import com.example.collabodraw.repository.BoardRepository.PublicLink;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class PublicLinkService {
    private final BoardRepository boards;
    private final ApplicationEventPublisher events;
    private static final String SLUG = "[a-z0-9][a-z0-9_-]{0,79}";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String[] WORDS = """
            acorn amber apple arch atlas autumn arrow apricot aqua artist almond alpine
            bamboo bay beach bean bear berry birch bird blue boat book breeze brick brush bubble
            cabin cactus cake calm canyon cedar cherry circle citrus clay cliff cloud coast cocoa coral creek
            dawn deer delta desert dew dolphin dream drift dune dusk eagle earth echo ember fern field fig fire
            flint flower fly forest fox frost garden glass glow gold grape grass green grove guitar gull harbor
            hazel hill honey ice ink island ivory jade jasmine jet kite lake leaf lemon light lily lime lion lotus
            maple marble meadow melon mint mist moon moss mouse mountain music night oak ocean olive orange
            otter owl paper peach pearl pear pebble pen pine pink plum pond poppy purple quartz rain red reef
            ridge river robin rock rose ruby sail sand sea seed shadow shell silver sky snow solar song spark
            spring star stone storm stream summer sun sunset tea tiger trail tree tulip valley violet wave
            west whale white wind winter wolf wood yellow zebra
            """.trim().split("\\s+");

    public PublicLink get(Long boardId, Long ownerId) {
        PublicLink link = boards.findLink(boardId, ownerId);
        if (link == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return link;
    }

    public Board resolve(String slug) {
        Board board = slug.matches(SLUG) ? boards.findByPublicLink(slug) : null;
        if (board == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return board;
    }

    @Transactional
    public PublicLink update(Long boardId, Long ownerId, boolean enabled, String name, boolean generate) {
        PublicLink current = get(boardId, ownerId);
        String slug = current.slug();
        if (enabled && name != null) {
            slug = name.trim().toLowerCase(Locale.ROOT);
            if (!slug.matches(SLUG)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        boolean random = enabled && (generate || slug == null);
        for (int attempt = 0; attempt < 5; attempt++) {
            if (random) {
                slug = word() + "-" + word() + "-" + word();
                if (slug.equals(current.slug())) continue;
            }
            PublicLink next = new PublicLink(enabled, slug);
            if (next.equals(current)) return current;
            try {
                boards.updateLink(boardId, next);
                if (current.enabled()) events.publishEvent(new BoardChange(boardId, true, current.slug()));
                return next;
            } catch (DuplicateKeyException taken) {
                if (!random) break;
            }
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    private String word() {
        return WORDS[RANDOM.nextInt(WORDS.length)];
    }
}
