package com.example.collabodraw.service;

import com.example.collabodraw.model.dto.WhiteboardDto;
import com.example.collabodraw.model.entity.Board;
import com.example.collabodraw.model.entity.Template;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;

@Service
public class TemplateBoardService {
    private final TemplateService templateService;
    private final WhiteboardService whiteboardService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public TemplateBoardService(TemplateService templateService, WhiteboardService whiteboardService) {
        this.templateService = templateService;
        this.whiteboardService = whiteboardService;
    }

    @Transactional
    public Board createBoard(String key, Long ownerId) {
        Template template = templateService.getTemplateByKey(key);
        if (template == null && !"blank".equalsIgnoreCase(key)) {
            throw new IllegalArgumentException("Template not found");
        }
        String name = template != null && template.getName() != null && !template.getName().isBlank()
                ? template.getName() : "Blank";
        WhiteboardDto dto = new WhiteboardDto(whiteboardService.normalizeBoardName(name + " Board"), ownerId, false);
        Board board = whiteboardService.createWhiteboard(dto);
        whiteboardService.addUserToWhiteboard(board.getBoardId(), ownerId, "owner");

        if (TemplateService.isStarterTemplate(key)) {
            String snapshot;
            try {
                snapshot = objectMapper.writeValueAsString(Map.of(
                        "elements", TemplateStarterContent.elements(key),
                        "settings", TemplateStarterContent.settings()));
            } catch (JsonProcessingException ex) {
                throw new IllegalStateException("Unable to serialize template content", ex);
            }
            if (!whiteboardService.saveBoardSnapshot(board.getBoardId(), ownerId, snapshot, null)) {
                throw new IllegalStateException("Unable to save template content");
            }
        }

        // Count a use only after the board and any starter snapshot have been saved.
        templateService.incrementUsage(key);
        return board;
    }
}
