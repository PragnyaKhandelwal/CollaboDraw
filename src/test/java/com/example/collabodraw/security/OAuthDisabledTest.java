package com.example.collabodraw.security;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestRedirectFilter;
import org.springframework.security.oauth2.client.web.OAuth2LoginAuthenticationFilter;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("dev")
class OAuthDisabledTest {

    @Autowired
    private List<SecurityFilterChain> filterChains;

    @Test
    void googleOAuthFiltersAreNotConfiguredWhenDisabled() {
        assertThat(filterChains).isNotEmpty();

        List<Class<?>> filterTypes = filterChains.stream()
                .flatMap(chain -> chain.getFilters().stream())
                .map(Object::getClass)
                .toList();

        assertThat(filterTypes)
                .noneMatch(OAuth2AuthorizationRequestRedirectFilter.class::isAssignableFrom);

        assertThat(filterTypes)
                .noneMatch(OAuth2LoginAuthenticationFilter.class::isAssignableFrom);
    }
}