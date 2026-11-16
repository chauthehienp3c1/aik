package com.fictionmart.order;

import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

@Service
public class RestOutbound {
  private final RestTemplate restTemplate;

  public RestOutbound(RestTemplate restTemplate) {
    this.restTemplate = restTemplate;
  }

  public void pingCatalog() {
    restTemplate.postForObject("http://catalog-service/catalog/ping", null, String.class);
  }

  public void pingNowhere() {
    restTemplate.getForObject("http://unknown.example/nope", String.class);
  }
}