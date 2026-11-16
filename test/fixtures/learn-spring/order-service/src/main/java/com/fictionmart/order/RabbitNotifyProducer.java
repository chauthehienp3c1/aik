package com.fictionmart.order;

import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

@Service
public class RabbitNotifyProducer {
  private final RabbitTemplate rabbitTemplate;

  public RabbitNotifyProducer(RabbitTemplate rabbitTemplate) {
    this.rabbitTemplate = rabbitTemplate;
  }

  public void notifyPaid(String orderId) {
    rabbitTemplate.convertAndSend("ops.alerts", "payment.paid", orderId);
  }
}