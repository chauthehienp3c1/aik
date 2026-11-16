package com.fictionmart.payment;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

@Component
public class QueueConstListener {
  @RabbitListener(queues = QueueNames.PAID)
  public void onPaidViaConst(String payload) {}
}