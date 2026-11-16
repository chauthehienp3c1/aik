package com.fictionmart.order;

import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

@Service
public class WebClientOutbound {
  private final WebClient billingClient;

  public WebClientOutbound(WebClient billingClient) {
    this.billingClient = billingClient;
  }

  public void pingBilling() {
    billingClient
        .post()
        .uri("/billing/ping")
        .retrieve();
  }

  public void unresolvedUri() {
    billingClient
        .get()
        .uri("${billing.url}/nope")
        .retrieve();
  }
}