package com.fictionmart.order;

import org.springframework.web.bind.annotation.RequestMapping;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class OrderController {

  @PostMapping("/orders")
  public OrderResponse place(@Valid @RequestBody OrderRequest body) {
    return new OrderResponse("ORD-001", body.amountCents());
  }

  @PreAuthorize("hasRole('OPS')")
  @PostMapping("/orders/{id}/cancel")
  public void cancel() {
    /* admin cancel */
  }
}