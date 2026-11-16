package com.fictionmart.payment;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** Duplicate handler for ambiguous edge tests only. */
@RestController
public class PaymentChargeV2Controller {
  @PostMapping("/payments/charge-ambiguous")
  public String chargeAmbiguousA() {
    return "a";
  }
}